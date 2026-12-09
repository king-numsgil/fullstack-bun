// The filesystem tools over notes, for the MCP endpoint (and over HTTP, as procedures in
// app/routes/api/(authed)/fs/). paths.ts says how notes are files, frontmatter.ts how a
// note reads as one. Everything goes through the notes store, so policies.ts decides what
// a tool sees and changes, as in the app. Answers and errors are text for a model.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { diffLines } from "@/app/markdown/diff.ts";
import { noteFields, notes, refusal, type NoteFields, type NoteSource, type NoteSummary } from "../notes.ts";
import type { Ulid } from "../ulid.ts";
import { fromFile, toFile } from "./frontmatter.ts";
import { computedProblems } from "./queries.ts";
import { EXTENSION, locate, locateForWrite, openSpace, type SpaceTree } from "./paths.ts";

/** What a tool answers: the text the model reads. Changes also say which space they touched. */
export interface ToolText {
    text: string;
}
export interface ToolChange extends ToolText {
    spaceId: Ulid;
}

/** A tree entry, as the reference filesystem server's `directory_tree` gives it. */
export interface TreeEntry {
    name: string;
    type: "file" | "directory";
    children?: TreeEntry[];
}

/** Fields checked as the app checks them: the fields to save, or why it would refuse them. */
function verdict(fields: NoteFields): { ok: true; fields: NoteFields } | { ok: false; reasons: string } {
    const result = noteFields.safeParse(fields);
    if (result.success) return { ok: true, fields: result.data };
    const reasons = result.error.issues
        .map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
        .join("; ");
    return { ok: false, reasons };
}

/** Fields checked as the app checks them; a refusal is INVALID_INPUT with the reasons. */
function checked(fields: NoteFields): NoteFields {
    const found = verdict(fields);
    if (!found.ok) throw new RpcError("INVALID_INPUT", found.reasons);
    return found.fields;
}

/** A note's fields with its file's new content: the body, and the front matter's, when it has some. */
function withContent(note: NoteSource, content: string): NoteFields {
    const { meta, body } = fromFile(content);
    return {
        ...fieldsOf(note),
        body,
        ...(meta && { tags: meta.tags, properties: meta.properties }),
        visibility: meta?.visibility ?? note.visibility,
    };
}

/** The fields of a note as it is, ready to change and save. */
function fieldsOf(note: NoteSource): NoteFields {
    return {
        title: note.title,
        body: note.body,
        parentId: note.parentId,
        tags: note.tags,
        properties: note.properties,
        visibility: note.visibility,
        sharedWith: note.sharedWith,
        portraitId: note.portraitId,
    };
}

/** An editor's copy of a note; a reader is FORBIDDEN (they know it exists). */
async function editable(db: SQL, viewer: SessionUser, id: Ulid): Promise<NoteSource> {
    const note = await notes.source(db, viewer, id);
    if (!note.canEdit) {
        throw await refusal(db, viewer, id);
    }
    return note;
}

const asFile = (note: NoteSource) =>
    toFile({ visibility: note.visibility, tags: note.tags, properties: note.properties }, note.body);

/** Each note in a folder, then (when it has children) its own folder. */
function* entries(tree: SpaceTree, id: Ulid | null): Generator<{ note: NoteSummary; folder: boolean }> {
    for (const note of tree.childrenOf(id)) {
        yield { note, folder: false };
        if (tree.childrenOf(note.id).length > 0) {
            yield { note, folder: true };
        }
    }
}

/** Whether a name or a path relative to the listing's start matches one of the glob patterns. */
function excluded(patterns: Bun.Glob[], name: string, relative: string): boolean {
    return patterns.some((glob) => glob.match(name) || glob.match(relative));
}

/** Creates the folders a path names that are not notes yet, as empty notes; resolves with the innermost. */
async function ensureParents(
    db: SQL,
    viewer: SessionUser,
    tree: SpaceTree,
    titles: string[],
    visibility: NoteFields["visibility"],
): Promise<{ parentId: Ulid | null; created: string[] }> {
    let parentId: Ulid | null = null;
    const created: string[] = [];
    for (const title of titles) {
        const found = tree.find(title);
        if (found) {
            parentId = found.id;
            continue;
        }
        const note = await notes.create(
            db,
            viewer,
            tree.folder.space.id,
            checked({
                title,
                body: "",
                parentId,
                tags: [],
                properties: [],
                visibility,
                sharedWith: [],
                portraitId: null,
            }),
        );
        parentId = note.id;
        created.push(note.title);
    }
    return { parentId, created };
}

/** Lines of a unified diff (3 lines of context), as `diff -u` writes them. */
export function unifiedDiff(path: string, before: string, after: string): string {
    const CONTEXT = 3;
    const rows: { kind: "same" | "added" | "removed"; text: string; old: number; new: number }[] = [];
    let oldLine = 1;
    let newLine = 1;
    for (const line of diffLines(before, after)) {
        rows.push({ ...line, old: oldLine, new: newLine });
        if (line.kind !== "added") oldLine++;
        if (line.kind !== "removed") newLine++;
    }
    const changed = rows.flatMap((row, index) => (row.kind === "same" ? [] : [index]));
    if (changed.length === 0) {
        return "No changes.";
    }
    const out = [`--- ${path}`, `+++ ${path}`];
    let i = 0;
    while (i < changed.length) {
        const start = Math.max(0, changed[i]! - CONTEXT);
        let end = changed[i]! + CONTEXT + 1;
        while (i + 1 < changed.length && changed[i + 1]! - CONTEXT <= end) {
            i++;
            end = changed[i]! + CONTEXT + 1;
        }
        i++;
        const hunk = rows.slice(start, Math.min(end, rows.length));
        const oldCount = hunk.filter((row) => row.kind !== "added").length;
        const newCount = hunk.filter((row) => row.kind !== "removed").length;
        out.push(`@@ -${hunk[0]!.old},${oldCount} +${hunk[0]!.new},${newCount} @@`);
        for (const row of hunk) {
            out.push(`${row.kind === "same" ? " " : row.kind === "added" ? "+" : "-"}${row.text}`);
        }
    }
    return out.join("\n");
}

export const fsTools = {
    /** "[DIR] name" and "[FILE] name.md" lines: the spaces at the root, else a folder's notes. */
    async listDirectory(db: SQL, viewer: SessionUser, path: string): Promise<ToolText> {
        const found = await locate(db, viewer, path);
        if (found.kind === "root") {
            return {
                text:
                    found.folders.map((folder) => `[DIR] ${folder.name}`).join("\n") ||
                    "You have no spaces yet: create one in the app.",
            };
        }
        const lines = [...entries(found.tree, found.kind === "note" ? found.note.id : null)].map(({ note, folder }) =>
            folder ? `[DIR] ${note.title}` : `[FILE] ${note.title}${EXTENSION}`,
        );
        return { text: lines.join("\n") || "This folder is empty." };
    },

    /** The folder's contents, recursively, as JSON (the reference server's shape). */
    async directoryTree(db: SQL, viewer: SessionUser, path: string, exclude: string[]): Promise<ToolText> {
        const patterns = exclude.map((pattern) => new Bun.Glob(pattern));
        const build = (tree: SpaceTree, id: Ulid | null, prefix: string): TreeEntry[] =>
            [...entries(tree, id)].flatMap(({ note, folder }): TreeEntry[] => {
                const name = folder ? note.title : `${note.title}${EXTENSION}`;
                const relative = prefix === "" ? name : `${prefix}/${name}`;
                if (excluded(patterns, name, relative)) {
                    return [];
                }
                return folder
                    ? [{ name, type: "directory", children: build(tree, note.id, relative) }]
                    : [{ name, type: "file" }];
            });
        const found = await locate(db, viewer, path);
        if (found.kind === "root") {
            const spaces: TreeEntry[] = [];
            for (const folder of found.folders) {
                if (excluded(patterns, folder.name, folder.name)) {
                    continue;
                }
                const tree = await openSpace(db, viewer, folder);
                spaces.push({ name: folder.name, type: "directory", children: build(tree, null, folder.name) });
            }
            return { text: JSON.stringify(spaces, null, 2) };
        }
        const tree = build(found.tree, found.kind === "note" ? found.note.id : null, "");
        return { text: JSON.stringify(tree, null, 2) };
    },

    /** The note as a Markdown file: front matter, then the body. `head`/`tail`: only the first or last lines. */
    async readFile(
        db: SQL,
        viewer: SessionUser,
        path: string,
        lines: { head?: number; tail?: number } = {},
    ): Promise<ToolText> {
        if (lines.head !== undefined && lines.tail !== undefined) {
            throw new RpcError("INVALID_INPUT", "Give head or tail, not both");
        }
        const found = await locate(db, viewer, path);
        if (found.kind !== "note") {
            throw new RpcError(
                "INVALID_INPUT",
                `"${path}" is ${found.kind === "root" ? "the root" : "a space"}, not a note: list it with list_directory`,
            );
        }
        const text = asFile(await notes.source(db, viewer, found.note.id));
        if (lines.head !== undefined) {
            return { text: text.split("\n").slice(0, lines.head).join("\n") };
        }
        if (lines.tail !== undefined) {
            return { text: text.split("\n").slice(-lines.tail).join("\n") };
        }
        return { text };
    },

    /** Several notes, each after its path; one that fails says why in its place. */
    async readMultipleFiles(db: SQL, viewer: SessionUser, paths: string[]): Promise<ToolText> {
        const parts = await Promise.all(
            paths.map(async (path) => {
                try {
                    return `${path}:\n${(await fsTools.readFile(db, viewer, path)).text}\n`;
                } catch (error) {
                    return `${path}: Error - ${error instanceof Error ? error.message : String(error)}`;
                }
            }),
        );
        return { text: parts.join("\n---\n") };
    },

    /**
     * The paths of the notes and folders under `path` whose name matches: a glob pattern
     * (`*`, `?`, `[...]`, `{a,b}`) against the name or the path below `path`, else the text
     * anywhere in the name. Case is ignored.
     */
    async searchFiles(
        db: SQL,
        viewer: SessionUser,
        path: string,
        pattern: string,
        exclude: string[],
    ): Promise<ToolText> {
        const glob = /[*?[\]{}]/.test(pattern) ? new Bun.Glob(pattern.toLowerCase()) : null;
        const matches = (name: string, relative: string) =>
            glob
                ? glob.match(name.toLowerCase()) || glob.match(relative.toLowerCase())
                : name.toLowerCase().includes(pattern.toLowerCase());
        const patterns = exclude.map((excludePattern) => new Bun.Glob(excludePattern));
        const found: string[] = [];
        const walk = (tree: SpaceTree, id: Ulid | null, prefix: string) => {
            for (const { note, folder } of entries(tree, id)) {
                const name = folder ? note.title : `${note.title}${EXTENSION}`;
                const relative = prefix === "" ? name : `${prefix}/${name}`;
                if (excluded(patterns, name, relative)) {
                    continue;
                }
                if (matches(name, relative)) {
                    found.push(folder ? tree.folderPath(note) : tree.path(note));
                }
                if (folder) {
                    walk(tree, note.id, relative);
                }
            }
        };
        const start = await locate(db, viewer, path);
        if (start.kind === "root") {
            for (const folder of start.folders) {
                walk(await openSpace(db, viewer, folder), null, "");
            }
        } else {
            walk(start.tree, start.kind === "note" ? start.note.id : null, "");
        }
        return { text: found.join("\n") || "No matches found." };
    },

    /**
     * Replaces a note's text, or creates the note (owner and editors). Front matter sets its
     * visibility, tags and properties; without front matter they stay as they are. Folders
     * the path names that are not notes yet are created as empty notes. An existing note stays
     * where it is, whatever folders the path names: `move_file` moves.
     */
    async writeFile(db: SQL, viewer: SessionUser, path: string, content: string): Promise<ToolChange> {
        const target = await locateForWrite(db, viewer, path);
        const { meta, body } = fromFile(content);
        const spaceId = target.tree.folder.space.id;
        if (target.existing) {
            const note = await editable(db, viewer, target.existing.id);
            const fields = checked(withContent(note, content));
            await notes.update(db, viewer, note.id, fields, { baseVersion: note.version });
            const problems = await computedProblems(db, viewer, spaceId, note.id, fields.body);
            return { text: `Wrote ${target.tree.path(target.existing)}${problems}`, spaceId };
        }
        const visibility = meta?.visibility ?? "private";
        // The note's own fields are checked before any parent is created.
        const fields = checked({
            title: target.title,
            body,
            parentId: null,
            tags: meta?.tags ?? [],
            properties: meta?.properties ?? [],
            visibility,
            sharedWith: [],
            portraitId: null,
        });
        const { parentId, created } = await ensureParents(db, viewer, target.tree, target.parents, visibility);
        const note = await notes.create(db, viewer, spaceId, { ...fields, parentId });
        const where = [target.tree.root, ...target.parents.map((title) => target.tree.find(title)?.title ?? title)];
        const madeParents = created.length > 0 ? `, and the empty parent note(s) ${created.join(", ")}` : "";
        const problems = await computedProblems(db, viewer, spaceId, note.id, fields.body);
        return {
            text: `Created ${[...where, `${note.title}${EXTENSION}`].join("/")}${madeParents}${problems}`,
            spaceId,
        };
    },

    /**
     * Exact replacements in the note as a file (front matter included), each `oldText`
     * found exactly once, applied in order. Answers with the diff; `dryRun` only shows it.
     */
    async editFile(
        db: SQL,
        viewer: SessionUser,
        path: string,
        edits: { oldText: string; newText: string }[],
        dryRun: boolean,
    ): Promise<ToolChange> {
        const found = await locate(db, viewer, path);
        if (found.kind !== "note") {
            throw new RpcError("INVALID_INPUT", `"${path}" is not a note`);
        }
        const note = await editable(db, viewer, found.note.id);
        const before = asFile(note);
        let after = before;
        for (const [index, edit] of edits.entries()) {
            const which = edits.length > 1 ? `Edit ${index + 1}: ` : "";
            if (edit.oldText === "") {
                throw new RpcError("INVALID_INPUT", `${which}oldText is empty: give the exact text to replace`);
            }
            const count = after.split(edit.oldText).length - 1;
            if (count === 0) {
                throw new RpcError(
                    "INVALID_INPUT",
                    `${which}oldText was not found in ${found.tree.path(found.note)}. It must match the file exactly, ` +
                        "whitespace and line breaks included: read_file it again.",
                );
            }
            if (count > 1) {
                throw new RpcError(
                    "INVALID_INPUT",
                    `${which}oldText is found ${count} times in ${found.tree.path(found.note)}: include more of the text around it so it is found once.`,
                );
            }
            after = after.replace(edit.oldText, () => edit.newText);
        }
        const notePath = found.tree.path(found.note);
        const diff = unifiedDiff(notePath, before, after);
        if (after === before)
            return { text: dryRun ? `Dry run, nothing saved:\n${diff}` : diff, spaceId: note.spaceId };
        if (dryRun) {
            // What the real edit would answer: refused, with the same reasons, or saved.
            const check = verdict(withContent(note, after));
            const refused = check.ok ? "" : ` (saving it would be refused: ${check.reasons})`;
            return { text: `Dry run, nothing saved${refused}:\n${diff}`, spaceId: note.spaceId };
        }
        const fields = checked(withContent(note, after));
        await notes.update(db, viewer, note.id, fields, { baseVersion: note.version });
        const problems = await computedProblems(db, viewer, note.spaceId, note.id, fields.body);
        return { text: `${diff}${problems}`, spaceId: note.spaceId };
    },

    /**
     * Renames a note and/or moves it to another folder of the same space (owner and editors).
     * The destination must not be another note; folders it names that do not exist are
     * created as empty notes. Links to a renamed note follow it.
     */
    async moveFile(db: SQL, viewer: SessionUser, source: string, destination: string): Promise<ToolChange> {
        const from = await locate(db, viewer, source);
        if (from.kind !== "note") {
            throw new RpcError("INVALID_INPUT", `"${source}" is not a note: spaces are renamed in the app`);
        }
        const to = await locateForWrite(db, viewer, destination);
        if (to.tree.folder.space.id !== from.tree.folder.space.id) {
            throw new RpcError(
                "INVALID_INPUT",
                "A note cannot move to another space: write it there with write_file, then delete this one",
            );
        }
        if (to.existing && to.existing.id !== from.note.id) {
            throw new RpcError("CONFLICT", `${to.tree.path(to.existing)} already exists`);
        }
        const note = await editable(db, viewer, from.note.id);
        const oldPath = from.tree.path(from.note);
        const { parentId, created } = await ensureParents(db, viewer, to.tree, to.parents, note.visibility);
        const fields = checked({ ...fieldsOf(note), title: to.title, parentId });
        await notes.update(db, viewer, note.id, fields, { baseVersion: note.version });
        const after = await locate(db, viewer, `/${to.tree.folder.name}/${fields.title}${EXTENSION}`);
        const newPath = after.kind === "note" ? after.tree.path(after.note) : destination;
        const renamed = fields.title !== note.title ? " Links to it now use its new title." : "";
        const madeParents = created.length > 0 ? ` Created the empty parent note(s) ${created.join(", ")}.` : "";
        return { text: `Moved ${oldPath} to ${newPath}.${renamed}${madeParents}`, spaceId: note.spaceId };
    },

    /** Moves a note to its space's trash (owner and editors); its children move up to the top. */
    async deleteFile(db: SQL, viewer: SessionUser, path: string): Promise<ToolChange> {
        const found = await locate(db, viewer, path);
        if (found.kind !== "note") {
            throw new RpcError("INVALID_INPUT", `"${path}" is not a note: spaces are deleted in the app`);
        }
        const notePath = found.tree.path(found.note);
        const children = found.tree.childrenOf(found.note.id).length;
        const { spaceId } = await notes.remove(db, viewer, found.note.id);
        const moved = children > 0 ? ` Its ${children} child note(s) moved to the top of the space.` : "";
        return {
            text: `Moved ${notePath} to the trash: it can be restored from the space's trash for 30 days.${moved}`,
            spaceId,
        };
    },
};
