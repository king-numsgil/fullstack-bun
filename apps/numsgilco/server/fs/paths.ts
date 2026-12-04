// Notes as files, for the filesystem tools (MCP): each space is a folder at the root, a note
// is "<title>.md" in its parent's folder, and a note with children is also a folder of the
// same name ("Start here.md" next to "Start here/"), as in Obsidian's folder notes. Titles
// are unique in their space, so a note is found by its file name alone: the folders a path
// names are not checked, and a model that gets them wrong still reaches the note.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { notes, type NoteSummary } from "../notes.ts";
import { spaces, type Space } from "../spaces.ts";
import type { Ulid } from "../ulid.ts";

export const EXTENSION = ".md";

/** A path's names: both slashes separate, empty parts and "." are dropped, ".." goes up. */
export function pathSegments(path: string): string[] {
    const out: string[] = [];
    for (const part of path.split(/[/\\]+/)) {
        const name = part.trim();
        if (name === "" || name === ".") {
            continue;
        }
        if (name === "..") {
            out.pop();
            continue;
        }
        out.push(name);
    }
    return out;
}

/** The note title a file name stands for: the name without its ".md". */
export function titleOf(name: string): string {
    return name.toLowerCase().endsWith(EXTENSION) ? name.slice(0, -EXTENSION.length).trim() : name;
}

/** A space as a folder: its name, or "name (id)" when two of the caller's spaces share one. */
export interface SpaceFolder {
    space: Space;
    name: string;
}

export async function spaceFolders(db: SQL, viewer: SessionUser): Promise<SpaceFolder[]> {
    const list = await spaces.list(db, viewer);
    const counts = new Map<string, number>();
    for (const space of list) {
        counts.set(space.name.toLowerCase(), (counts.get(space.name.toLowerCase()) ?? 0) + 1);
    }
    return list.map((space) => ({
        space,
        name: (counts.get(space.name.toLowerCase()) ?? 0) > 1 ? `${space.name} (${space.id})` : space.name,
    }));
}

/** The folder a path's first name means: by folder name, else by space name or id, ignoring case. */
function findFolder(folders: SpaceFolder[], name: string): SpaceFolder {
    const key = name.toLowerCase();
    const found =
        folders.find((folder) => folder.name.toLowerCase() === key) ??
        folders.find((folder) => folder.space.id.toLowerCase() === key) ??
        folders.find((folder) => folder.space.name.toLowerCase() === key);
    if (!found) {
        const known = folders.map((folder) => `/${folder.name}`).join(", ");
        throw new RpcError(
            "NOT_FOUND",
            folders.length === 0
                ? `No space "${name}": you have no spaces yet.`
                : `No space "${name}". Your spaces are: ${known}`,
        );
    }
    return found;
}

/** The notes of one space the caller may read, indexed for paths. */
export class SpaceTree {
    private readonly byId = new Map<Ulid, NoteSummary>();
    private readonly byTitle = new Map<string, NoteSummary>();
    private readonly children = new Map<Ulid | null, NoteSummary[]>();

    constructor(
        readonly folder: SpaceFolder,
        readonly notes: NoteSummary[],
    ) {
        for (const note of notes) {
            this.byId.set(note.id, note);
            this.byTitle.set(note.title.toLowerCase(), note);
        }
        // `notes` comes sorted by title, so each list of children is too.
        for (const note of notes) {
            const parent = this.parentOf(note);
            this.children.set(parent, [...(this.children.get(parent) ?? []), note]);
        }
    }

    /** The note's parent as the caller sees it: one they cannot read leaves the note at the top. */
    parentOf(note: NoteSummary): Ulid | null {
        return note.parentId !== null && this.byId.has(note.parentId) ? note.parentId : null;
    }

    /** The notes in a folder: the space's top (null) or a note's children. */
    childrenOf(id: Ulid | null): NoteSummary[] {
        return this.children.get(id) ?? [];
    }

    find(title: string): NoteSummary | undefined {
        return this.byTitle.get(title.toLowerCase());
    }

    /** "/<space>/<parents...>/<title>" (without ".md"): the note's folder, and its file's path once ".md" is added. */
    private base(note: NoteSummary): string {
        const names = [note.title];
        const seen = new Set<Ulid>([note.id]);
        for (let parent = this.parentOf(note); parent !== null && !seen.has(parent);) {
            seen.add(parent);
            const above = this.byId.get(parent);
            if (!above) {
                break;
            }
            names.unshift(above.title);
            parent = this.parentOf(above);
        }
        return `/${this.folder.name}/${names.join("/")}`;
    }

    /** The note's file: "/<space>/<parents...>/<title>.md". */
    path(note: NoteSummary): string {
        return `${this.base(note)}${EXTENSION}`;
    }

    /** The note's folder, which holds its children: "/<space>/<parents...>/<title>". */
    folderPath(note: NoteSummary): string {
        return this.base(note);
    }

    /** The space's own folder: "/<space>". */
    get root(): string {
        return `/${this.folder.name}`;
    }
}

/** The space's notes the caller may read, as a tree. */
export async function openSpace(db: SQL, viewer: SessionUser, folder: SpaceFolder): Promise<SpaceTree> {
    return new SpaceTree(folder, await notes.tree(db, viewer, folder.space.id));
}

/** What a path names: the root (the spaces), a space's folder, or a note (its file or its folder). */
export type Located =
    | { kind: "root"; folders: SpaceFolder[] }
    | { kind: "space"; tree: SpaceTree }
    | { kind: "note"; tree: SpaceTree; note: NoteSummary };

/** Finds what a path names; a note that is not there (or not readable) is NOT_FOUND. */
export async function locate(db: SQL, viewer: SessionUser, path: string): Promise<Located> {
    const segments = pathSegments(path);
    const folders = await spaceFolders(db, viewer);
    const [first, ...rest] = segments;
    if (first === undefined) {
        return { kind: "root", folders };
    }
    const tree = await openSpace(db, viewer, findFolder(folders, first));
    const last = rest.at(-1);
    if (last === undefined) {
        return { kind: "space", tree };
    }
    const note = tree.find(titleOf(last));
    if (!note) {
        throw new RpcError("NOT_FOUND", `No note "${titleOf(last)}" in ${tree.root}`);
    }
    return { kind: "note", tree, note };
}

/** Where a file is to be written: its space, the note there if any, and the folders above it. */
export interface WriteTarget {
    tree: SpaceTree;
    title: string;
    existing: NoteSummary | null;
    /** The titles of the folders the path names, outermost first. */
    parents: string[];
}

/** For writing: the path must name a file inside a space ("/<space>/.../<title>.md"). */
export async function locateForWrite(db: SQL, viewer: SessionUser, path: string): Promise<WriteTarget> {
    const segments = pathSegments(path);
    const folders = await spaceFolders(db, viewer);
    const [first, ...rest] = segments;
    const last = rest.at(-1);
    if (first === undefined || last === undefined) {
        throw new RpcError(
            "INVALID_INPUT",
            `"${path}" is ${first === undefined ? "the root" : "a space"}, not a note: write to "/<space>/<title>.md"`,
        );
    }
    const tree = await openSpace(db, viewer, findFolder(folders, first));
    const title = titleOf(last);
    return {
        tree,
        title,
        existing: tree.find(title) ?? null,
        parents: rest.slice(0, -1).map(titleOf),
    };
}
