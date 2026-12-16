// The query tools, for the MCP endpoint: render_note (a note as a reader sees it: its
// Markdown with each ```query block replaced by its results, each `= value` by its value, the
// ```vars blocks (code: only what fails in them shows) and the constructs for people (meters,
// plots, controls) left out, and each embedded rules entry by its text) and query_notes (one query,
// run in a space or in a note, which it then reads as `this`). Results are Markdown tables
// whose first column is each note's file path, so the model can read_file any row.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { findBlocks, type Block } from "@/app/markdown/blocks.ts";
import { replaceInlineValues } from "@/app/markdown/inline-values.ts";
import { expandRenderEmbeds, expandRulesEmbeds } from "../markdown.ts";
import { loadNoteRenders } from "../renders/embeds.ts";
import { notes } from "../notes.ts";
import { loadRulesEntries } from "../rules/links.ts";
import type { QueryResult } from "@/app/markdown/compute/evaluate.ts";
import {
    blockKey,
    COMPUTED_FENCES,
    evaluateQuery,
    selfNote,
    type BlockOutcome,
    type QueryOutcome,
    type ValueOutcome,
} from "@/app/markdown/compute/outcomes.ts";
import { loadQueryNotes } from "../query/load.ts";
import { runBody } from "../query/run.ts";
import type { Ulid } from "../ulid.ts";
import { locate, openSpace, spaceFolders, type SpaceTree } from "./paths.ts";
import type { ToolText } from "./tools.ts";

/** Past this many rows, a result says how many it left out: a query without `limit` lists a whole space. */
export const MAX_ROWS = 200;
/** As deep as the renderer goes (server/markdown.ts). */
const MAX_DEPTH = 8;

/** A cell's text, safe inside a Markdown table row. */
const cell = (text: string) =>
    text
        .replaceAll("\\", "\\\\")
        .replaceAll("|", "\\|")
        .replace(/\s*\n\s*/g, " ");

/** A result as a Markdown table: the note's path, then a column per value. */
export function resultTable(result: QueryResult, tree: SpaceTree): string {
    const count = result.rows.length;
    if (count === 0) {
        return "No notes match this query.";
    }
    const head = ["Note", ...result.query.columns.map((column) => column.label)];
    const lines = [
        `${count} note${count === 1 ? "" : "s"}:`,
        "",
        `| ${head.map(cell).join(" | ")} |`,
        `| ${head.map(() => "---").join(" | ")} |`,
    ];
    for (const row of result.rows.slice(0, MAX_ROWS)) {
        const found = tree.find(row.note.title);
        const path = found ? tree.path(found) : row.note.title;
        lines.push(`| ${[path, ...row.cells].map(cell).join(" | ")} |`);
    }
    if (count > MAX_ROWS) {
        lines.push("", `And ${count - MAX_ROWS} more: add a limit, or narrow the query.`);
    }
    return lines.join("\n");
}

/** What a query block becomes: its results, or its mistake. */
function outcomeText(outcome: QueryOutcome | undefined, tree: SpaceTree): string {
    if (!outcome) return "This query was not run.";
    return outcome.ok ? resultTable(outcome.result, tree) : `This query has a mistake: ${outcome.error}`;
}

/**
 * What a computed construct becomes: a ```vars block is code that shows nothing (its values show
 * where `= values` and queries ask for them) but what fails in it, as on the page; meters, plots
 * and controls are for people, left out.
 */
export function blockText(computed: BlockOutcome | undefined): string {
    if (!computed) return "This block was not computed.";
    switch (computed.kind) {
        case "vars": {
            const problems = blockProblems(computed);
            return problems.length === 0
                ? LEFT_OUT
                : ["This vars block has problems:", ...problems.map((problem) => `- ${problem}`)].join("\n");
        }
        case "meter":
        case "plot":
        case "controls":
            return LEFT_OUT;
    }
}

/** Where a block was left out; the blank lines around it then become one paragraph break. */
const LEFT_OUT = "\u0000left-out\u0000";

/** `text` without the marks of blocks left out, and without the blank lines they leave behind. */
const closeGaps = (text: string) =>
    text.replace(/(?:\n[ \t>]*)*(?:\u0000left-out\u0000(?:[ \t>]*\n)*)+/g, (gap, offset: number) =>
        offset === 0 || offset + gap.length === text.length ? "" : "\n\n",
    );

/** What went wrong in a computed construct, for `computedProblems`: one line each. */
function blockProblems(computed: BlockOutcome): string[] {
    switch (computed.kind) {
        case "vars":
            return [
                ...computed.outcome.rows.flatMap((row) => (row.error === null ? [] : [`${row.label}: ${row.error}`])),
                ...computed.outcome.mistakes.map((mistake) => `A vars block: ${mistake}`),
            ];
        case "meter":
            return [
                ...computed.outcome.meters.flatMap((meter) =>
                    meter.error === null ? [] : [`The meter ${meter.label}: ${meter.error}`],
                ),
                ...computed.outcome.mistakes.map((mistake) => `A meter block: ${mistake}`),
            ];
        case "plot":
            return [
                ...(computed.outcome.error === null ? [] : [`A plot: ${computed.outcome.error}`]),
                ...computed.outcome.mistakes.map((mistake) => `A plot block: ${mistake}`),
            ];
        case "controls":
            return [
                ...computed.outcome.controls.flatMap((control) =>
                    control.error === null ? [] : [`The control for ${control.property}: ${control.error}`],
                ),
                ...computed.outcome.mistakes.map((mistake) => `A controls block: ${mistake}`),
            ];
    }
}

/** A `= value` in the text: its value (a dash when it has none), or the code as written and its mistake. */
function valueText(whole: string, outcome: ValueOutcome | undefined): string {
    if (!outcome) return whole;
    if (!outcome.ok) return `${whole} (this value has a mistake: ${outcome.error})`;
    return outcome.text === "" ? "—" : outcome.text;
}

/**
 * `source` with each query block and computed construct (in containers and callouts too)
 * replaced by what it gives: `run` gets the block's fence name and content.
 */
function withResults(source: string, run: (name: string, content: string) => string, depth = 0): string {
    if (depth > MAX_DEPTH) return source;
    const blocks = findBlocks(source, COMPUTED_FENCES);
    let out = "";
    let at = 0;
    for (const block of blocks) {
        out += source.slice(at, block.from) + rewrite(source, block, run, depth);
        at = block.to;
    }
    return out + source.slice(at);
}

function rewrite(source: string, block: Block, run: (name: string, content: string) => string, depth: number): string {
    const written = source.slice(block.from, block.to);
    if (block.kind === "fence") {
        // Its results in its place, as on the note's page; read_file has the block as written.
        return run(block.name, block.content);
    }
    const inner = withResults(block.content, run, depth + 1);
    if (inner === block.content) return written;
    if (block.kind === "container") {
        const start = written.indexOf(block.content);
        return start < 0 ? written : written.slice(0, start) + inner + written.slice(start + block.content.length);
    }
    // A callout: its first line, then its content quoted again line by line.
    const [header] = written.split("\n");
    return [header, ...inner.split("\n").map((line) => (line === "" ? ">" : `> ${line}`))].join("\n");
}

/**
 * What a saved body computes that went wrong, as lines to add to a tool's answer: values of its
 * ```vars blocks that could not be computed, `= values` and queries with a mistake, and calls
 * into other notes that missed. Empty when all is well, or when it computes nothing. Saving
 * refuses only what can be known without running (`varsProblems`); this is the rest.
 */
export async function computedProblems(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    noteId: Ulid,
    body: string,
): Promise<string> {
    const { queries, inline, blocks, notices } = await runBody(db, viewer, spaceId, { id: noteId }, body);
    const problems: string[] = [...blocks.values()].flatMap(blockProblems);
    for (const [source, outcome] of inline) if (!outcome.ok) problems.push(`\`= ${source}\`: ${outcome.error}`);
    for (const outcome of queries.values()) if (!outcome.ok) problems.push(`A query: ${outcome.error}`);
    problems.push(...notices);
    if (problems.length === 0) return "";
    return [
        "",
        "",
        "Saved, but what it computes has problems (render_note shows them in place):",
        ...problems.map((problem) => `- ${problem}`),
    ].join("\n");
}

export const queryTools = {
    /** A note as its readers see it: front-matter-free Markdown, each query replaced by its results. */
    async renderNote(db: SQL, viewer: SessionUser, path: string): Promise<ToolText> {
        const found = await locate(db, viewer, path);
        if (found.kind !== "note") {
            throw new RpcError(
                "INVALID_INPUT",
                `"${path}" is ${found.kind === "root" ? "the root" : "a space"}, not a note: list it with list_directory`,
            );
        }
        return renderLocated(db, viewer, found.tree, found.note.id);
    },

    /** The same, from the note's id (a chat project's prompt); NOT_FOUND when it cannot be read. */
    async renderNoteById(db: SQL, viewer: SessionUser, id: Ulid): Promise<ToolText> {
        const { spaceId } = await notes.source(db, viewer, id);
        const folder = (await spaceFolders(db, viewer)).find((each) => each.space.id === spaceId);
        if (!folder) {
            throw new RpcError("NOT_FOUND", "No such note");
        }
        return renderLocated(db, viewer, await openSpace(db, viewer, folder), id);
    },

    /** One query, in a space (no `this`) or in a note (`this`, never in its own results). */
    async queryNotes(db: SQL, viewer: SessionUser, path: string, query: string): Promise<ToolText> {
        const found = await locate(db, viewer, path);
        if (found.kind === "root") {
            throw new RpcError(
                "INVALID_INPUT",
                'Name a space ("/<space>") or a note in it ("/<space>/.../<title>.md")',
            );
        }
        const all = await loadQueryNotes(db, viewer, found.tree.folder.space.id);
        const self = found.kind === "note" ? selfNote(all, { id: found.note.id }) : null;
        const outcome = evaluateQuery(query, { notes: all, self });
        if (!outcome.ok) {
            throw new RpcError("INVALID_INPUT", `This query has a mistake: ${outcome.error}`);
        }
        return { text: resultTable(outcome.result, found.tree) };
    },
};

/** A note's rendered Markdown, its space's tree giving the paths in query results. */
async function renderLocated(db: SQL, viewer: SessionUser, tree: SpaceTree, id: Ulid): Promise<ToolText> {
    // For readers, links to notes they cannot see are already plain text (not in code, where
    // queries, vars and values are, so those read the notes as written).
    const note = await notes.source(db, viewer, id);
    let text = note.body;
    if (text.includes("`") || text.includes("~~~")) {
        const { queries, inline, blocks } = await runBody(db, viewer, note.spaceId, { id: note.id }, note.body);
        text = replaceInlineValues(text, (source, whole) => valueText(whole, inline.get(source)));
        text = closeGaps(
            withResults(text, (name, content) =>
                name === "query"
                    ? outcomeText(queries.get(content), tree)
                    : blockText(blocks.get(blockKey(name, content))),
            ),
        );
    }
    // Embedded rules entries show their text, as on the page.
    if (text.includes("![[")) {
        text = expandRulesEmbeds(text, await loadRulesEntries(db, text));
    }
    // Renders show as Markdown images of their originals, or say they are unavailable.
    if (text.includes("render:")) {
        text = expandRenderEmbeds(text, await loadNoteRenders(db, note.spaceId, text));
    }
    return { text };
}
