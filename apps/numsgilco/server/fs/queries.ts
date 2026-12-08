// The query tools, for the MCP endpoint: render_note (a note as a reader sees it: its
// Markdown with each ```query block replaced by its results, and each embedded rules entry
// by its text) and query_notes (one query,
// run in a space or in a note, which it then reads as `this`). Results are Markdown tables
// whose first column is each note's file path, so the model can read_file any row.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { findBlocks, type Block } from "@/app/markdown/blocks.ts";
import { expandRulesEmbeds } from "../markdown.ts";
import { notes } from "../notes.ts";
import { loadRulesEntries } from "../rules/links.ts";
import type { QueryContext, QueryResult } from "../query/evaluate.ts";
import { loadQueryNotes } from "../query/load.ts";
import { evaluateQuery, selfNote, type QueryOutcome } from "../query/run.ts";
import { locate, type SpaceTree } from "./paths.ts";
import type { ToolText } from "./tools.ts";

/** Past this many rows, a result says how many it left out: a query without `limit` lists a whole space. */
export const MAX_ROWS = 200;

const QUERY_FENCE: ReadonlySet<string> = new Set(["query"]);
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
function outcomeText(outcome: QueryOutcome, tree: SpaceTree): string {
    return outcome.ok ? resultTable(outcome.result, tree) : `This query has a mistake: ${outcome.error}`;
}

/** `source` with each query block (in containers and callouts too) replaced by what it gives. */
function withResults(source: string, run: (query: string) => string, depth = 0): string {
    if (depth > MAX_DEPTH) return source;
    const blocks = findBlocks(source, QUERY_FENCE);
    let out = "";
    let at = 0;
    for (const block of blocks) {
        out += source.slice(at, block.from) + rewrite(source, block, run, depth);
        at = block.to;
    }
    return out + source.slice(at);
}

function rewrite(source: string, block: Block, run: (query: string) => string, depth: number): string {
    const written = source.slice(block.from, block.to);
    if (block.kind === "fence") {
        // Its results in its place, as on the note's page; read_file has the query as written.
        return run(block.content);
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
        // For readers, links to notes they cannot see are already plain text.
        const note = await notes.source(db, viewer, found.note.id);
        let text = note.body;
        if (text.includes("```")) {
            const all = await loadQueryNotes(db, viewer, note.spaceId);
            const context: QueryContext = { notes: all, self: selfNote(all, { id: note.id }) };
            text = withResults(text, (query) => outcomeText(evaluateQuery(query, context), found.tree));
        }
        // Embedded rules entries show their text, as on the page.
        if (text.includes("![[")) {
            text = expandRulesEmbeds(text, await loadRulesEntries(db, text));
        }
        return { text };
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
