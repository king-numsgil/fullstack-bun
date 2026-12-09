// What a Markdown construct is on the server: a function from its block to HTML. The block
// syntax is generic (app/markdown/blocks.ts); a construct only decides what its block means.
import type { Block } from "@/app/markdown/blocks.ts";
import type { QueryOutcome, VarsOutcome } from "../query/run.ts";

export type { Block } from "@/app/markdown/blocks.ts";

/** What a construct can ask of the renderer while it renders. */
export interface BlockContext {
    /** Markdown to HTML with the note's own renderer: links, math and nested blocks included. */
    render(markdown: string): string;
    /** One line of Markdown as inline HTML (no surrounding paragraph): titles and labels. */
    inline(markdown: string): string;
    /** The top-level blocks in some Markdown: for constructs made of named parts (columns, tabs). */
    blocks(markdown: string): Block[];
    /** An id unique to this rendering, for radio groups and labels. */
    id(prefix: string): string;
    /** The outcome of a ```query block with this source, run before rendering; undefined if it was not run. */
    query(source: string): QueryOutcome | undefined;
    /** A ```vars block with this content, computed before rendering; undefined if it was not. */
    vars(content: string): VarsOutcome | undefined;
}

/**
 * A construct. Its HTML goes into the page as is, so it must escape what the author wrote:
 * `escapeHtml` for text, `ctx.render` / `ctx.inline` for Markdown (which escape themselves).
 */
export interface BlockRenderer {
    render(block: Block, ctx: BlockContext): string;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

/** A name safe in a class or data attribute: letters, digits and dashes. */
export function slug(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9-]/g, "");
}
