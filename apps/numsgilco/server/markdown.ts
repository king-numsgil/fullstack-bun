// Notes' Markdown to HTML, on the server: Bun.markdown for the Markdown, Temml for the
// math (MathML, which browsers draw natively), HTMLRewriter for [[links]] and for unsafe
// addresses. The result goes into the page as HTML, so everything a note's author typed
// comes out escaped: raw HTML is off, and links and images keep safe addresses only.
import temml from "temml";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { extractMath, type MathRange } from "@/app/markdown/math.ts";
import { attachmentBlock, attachmentInline, sizeNote, type Attachment, type Attachments } from "./attachments.ts";
import { FENCE_NAMES, rendererFor } from "./blocks/index.ts";
import type { BlockContext } from "./blocks/types.ts";
import { highlight } from "./highlight.ts";
import type { QueryResults } from "./query/run.ts";

/**
 * What a body needs from the database to render, fetched before (rendering is synchronous):
 * `loadRenderData` in server/render.ts. Missing parts render as if the body had none.
 */
export interface RenderData {
    /** The outcomes of its ```query blocks, by source. */
    queries?: QueryResults;
    /** The attachments it names, by address. */
    attachments?: Attachments;
}

/** Where a [[link]] goes: a note, or the page that creates it. Null renders plain text. */
export interface LinkTarget {
    href: string;
    /** The note does not exist yet: the link offers to create it. */
    missing: boolean;
}

const MARKDOWN_OPTIONS = {
    wikiLinks: true,
    autolinks: true,
    // What the author types is shown as text, never run as HTML (readers see it too).
    noHtmlBlocks: true,
    noHtmlSpans: true,
    // Code blocks are fenced (```). Indented ones would hide math from the math pass, which
    // only knows fences and backticks.
    noIndentedCodeBlocks: true,
} as const;

// ---------------------------------------------------------------------------------------
// Math. Bun.markdown's `latexMath` option does nothing in Bun 1.4.5, and Markdown would
// eat the backslashes TeX needs (`\,` becomes `,`), so math is taken out before the
// Markdown pass (`extractMath`, shared with the editor), replaced by a token, rendered by
// Temml, and put back after.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

function renderMath(piece: MathRange): string {
    // Temml escapes everything it echoes, and refuses \href, \class and the like (`trust`
    // is off); a mistake renders as the TeX and the error, in red.
    return temml.renderToString(piece.tex, { displayMode: piece.display });
}

// ---------------------------------------------------------------------------------------
// Links.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** HTMLRewriter hands attribute values over still entity-encoded. */
function decodeEntities(value: string): string {
    return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
        if (name[0] === "#") {
            const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
        }
        return ENTITIES[name.toLowerCase()] ?? whole;
    });
}

/** The note a [[link]] names: what is before `#` (a heading) and `|` (the label). */
function linkTitle(target: string): string {
    return target.split("#")[0]!.trim();
}

/** Addresses that are safe to follow: http(s), mailto (links only), and same-site paths. */
function isSafeUrl(raw: string, schemes: readonly string[]): boolean {
    const url = decodeEntities(raw).trim();
    try {
        return schemes.includes(new URL(url).protocol);
    } catch {
        // Not absolute: a path, a fragment or a query, unless it hides a scheme.
        return !/^[^/?#]*:/.test(url);
    }
}

/** The titles a note's body links to, as written (deduplicated ignoring case). */
export function linkedTitles(body: string): string[] {
    const html = Bun.markdown.html(extractMath(body, () => "").text, MARKDOWN_OPTIONS);
    const titles = new Map<string, string>();
    new HTMLRewriter()
        .on("x-wikilink", {
            element(element) {
                const title = linkTitle(decodeEntities(element.getAttribute("data-target") ?? ""));
                if (title !== "" && !titles.has(title.toLowerCase())) {
                    titles.set(title.toLowerCase(), title);
                }
            },
        })
        .transform(html);
    return [...titles.values()];
}

/** `[[target]]`, `[[target#section]]`, `[[target|label]]`: the target, then the rest as written. */
const WIKILINK = /\[\[([^\]|#]*)((?:#[^\]|]*)?(?:\|[^\]]*)?)\]\]/g;

/**
 * `body` with every [[link]] to `from` (ignoring case) pointing at `to` instead, sections
 * and labels kept. Code (fenced blocks and backtick spans) is left as written, like the
 * renderer does.
 */
export function renameLinks(body: string, from: string, to: string): string {
    const key = from.trim().toLowerCase();
    return rewriteLinks(body, (whole, target, rest) =>
        target.trim().toLowerCase() === key ? `[[${to}${rest}]]` : whole,
    );
}

/**
 * `body` with every [[link]] to a note `visible` refuses as plain text: its label when it
 * has one (the target stays unsaid, as in the rendered page), else its target. For a
 * reader's copy of the Markdown.
 */
export function hideLinks(body: string, visible: (title: string) => boolean): string {
    return rewriteLinks(body, (whole, target, rest) => {
        if (target.trim() === "" || visible(target.trim())) {
            return whole;
        }
        const bar = rest.indexOf("|");
        return bar === -1 ? target.trim() : rest.slice(bar + 1);
    });
}

/** Rewrites each [[link]] outside code: `change` gets the link, its target and the rest as written. */
function rewriteLinks(body: string, change: (whole: string, target: string, rest: string) => string): string {
    const rewrite = (text: string) =>
        text.replace(WIKILINK, (whole: string, target: string, rest: string) => change(whole, target, rest));

    const out: string[] = [];
    let fence: string | null = null;
    for (const line of body.split("\n")) {
        if (fence !== null) {
            out.push(line);
            const close = line.match(FENCE);
            if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length && line.trim() === close[1]) {
                fence = null;
            }
            continue;
        }
        const open = line.match(FENCE);
        if (open) {
            fence = open[1]!;
            out.push(line);
            continue;
        }
        // Outside fences: rewrite between backtick spans (a link cannot span lines).
        let result = "";
        let i = 0;
        while (i < line.length) {
            const tick = line.indexOf("`", i);
            if (tick === -1) {
                result += rewrite(line.slice(i));
                break;
            }
            result += rewrite(line.slice(i, tick));
            let run = 1;
            while (line[tick + run] === "`") run++;
            const end = line.indexOf("`".repeat(run), tick + run);
            const stop = end === -1 ? tick + run : end + run;
            result += line.slice(tick, stop);
            i = stop;
        }
        out.push(result);
    }
    return out.join("\n");
}

/** How deep blocks nest before the inner ones are left as text. */
const MAX_DEPTH = 8;

/**
 * A note's body as HTML. `resolve` maps each [[link]]'s title to where it goes; it is
 * called synchronously, so look the titles up first (`linkedTitles`).
 *
 * Blocks (callouts, `:::` containers, named fences: app/markdown/blocks.ts) are taken out
 * first, each replaced by a token on a paragraph of its own; the rest renders as plain
 * Markdown, then each token's paragraph becomes its construct's HTML (server/blocks/).
 * Constructs render their contents with this same function, so blocks nest.
 *
 * `data`: what the body's queries found and the attachments it names (`RenderData`).
 */
export function renderMarkdown(
    body: string,
    resolve: (title: string) => LinkTarget | null,
    data: RenderData = {},
): string {
    const queries = data.queries ?? new Map();
    const attachments = data.attachments ?? new Map();
    const run = crypto.randomUUID().slice(0, 8);
    let ids = 0;

    const renderAt = (source: string, depth: number): string => {
        const blocks = depth >= MAX_DEPTH ? [] : findBlocks(source, FENCE_NAMES);
        if (blocks.length === 0) {
            return renderPlain(source, resolve, attachments);
        }
        const ctx: BlockContext = {
            render: (markdown) => renderAt(markdown, depth + 1),
            // No blocks in a title: rendered as plain Markdown, its paragraph unwrapped.
            inline: (markdown) =>
                renderAt(markdown.replace(/\n/g, " "), MAX_DEPTH)
                    .trim()
                    .replace(/^<p>([\s\S]*)<\/p>$/, "$1"),
            blocks: (markdown) => findBlocks(markdown, FENCE_NAMES),
            id: (prefix) => `${prefix}-${run}-${++ids}`,
            query: (source) => queries.get(source),
        };
        // Letters and digits only, so Markdown leaves the token alone.
        const nonce = crypto.randomUUID().replaceAll("-", "");
        const parts: string[] = [];
        let text = "";
        let at = 0;
        blocks.forEach((block, n) => {
            text += `${source.slice(at, block.from)}\n\nBLOCKx${nonce}x${n}x\n\n`;
            at = block.to;
            parts.push(rendererFor(block).render(block, ctx));
        });
        text += source.slice(at);
        return renderPlain(text, resolve, attachments).replace(
            new RegExp(`<p>BLOCKx${nonce}x(\\d+)x</p>\\n?|BLOCKx${nonce}x(\\d+)x`, "g"),
            (_whole, inParagraph: string | undefined, bare: string | undefined) =>
                parts[Number(inParagraph ?? bare)] ?? "",
        );
    };
    return renderAt(body, 0);
}

/** A fenced code block as Bun.markdown writes it: its language, then its escaped text. */
const CODE_BLOCK = /<pre><code(?: class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g;

/** Markdown with [[links]], math, attachments and colored code, without blocks. */
function renderPlain(body: string, resolve: (title: string) => LinkTarget | null, attachments: Attachments): string {
    // A token no note can contain: letters and digits only, so Markdown leaves it alone.
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const token = (n: number) => `MATHx${nonce}x${n}x`;
    // Attachments written as images: each becomes a token, then a block when it is alone in
    // its paragraph, else a link.
    const embedded: { file: Attachment; label: string }[] = [];
    const { text, math } = extractMath(body, token);
    const pattern = new RegExp(`MATHx${nonce}x(\\d+)x`, "g");
    // Math in an attribute (an image's alt, a link's address) goes back to its TeX: MathML
    // only belongs in text.
    const asTex = (value: string) =>
        value.replace(pattern, (whole, n: string) => {
            const piece = math[Number(n)];
            return piece ? (piece.display ? `$$${piece.tex}$$` : `$${piece.tex}$`) : whole;
        });

    const html = new HTMLRewriter()
        // First, so the handlers below see the restored values.
        .on("*", {
            element(element) {
                for (const [name, value] of [...element.attributes]) {
                    if (value.includes(nonce)) {
                        element.setAttribute(name, asTex(decodeEntities(value)));
                    }
                }
            },
        })
        .on("x-wikilink", {
            element(element) {
                const title = linkTitle(decodeEntities(element.getAttribute("data-target") ?? ""));
                const target = title === "" ? null : resolve(title);
                element.removeAttribute("data-target");
                if (target) {
                    element.tagName = "a";
                    element.setAttribute("href", target.href);
                    element.setAttribute("class", target.missing ? "wikilink missing" : "wikilink");
                } else {
                    element.tagName = "span";
                    element.setAttribute("class", "wikilink unknown");
                }
            },
        })
        .on("a[href]", {
            element(element) {
                const href = element.getAttribute("href") ?? "";
                if (!isSafeUrl(href, ["http:", "https:", "mailto:"])) {
                    element.removeAttribute("href");
                    return;
                }
                const file = attachments.get(decodeEntities(href));
                if (file) {
                    element.setAttribute("class", "attachment");
                    element.setAttribute("download", file.name);
                    element.after(sizeNote(file), { html: true });
                }
            },
        })
        .on("img[src]", {
            element(element) {
                const src = element.getAttribute("src") ?? "";
                if (!isSafeUrl(src, ["http:", "https:"])) {
                    element.removeAttribute("src");
                    return;
                }
                const file = attachments.get(decodeEntities(src));
                if (file) {
                    const label = asTex(decodeEntities(element.getAttribute("alt") ?? ""));
                    element.replace(`FILEx${nonce}x${embedded.push({ file, label }) - 1}x`);
                }
            },
        })
        .transform(Bun.markdown.html(text, MARKDOWN_OPTIONS))
        .replace(CODE_BLOCK, (_whole, language: string | undefined, code: string) => {
            const lang = decodeEntities(language ?? "");
            const kind = lang ? ` class="language-${escapeAttribute(lang)}"` : "";
            return `<pre><code${kind}>${highlight(decodeEntities(code), lang)}</code></pre>`;
        })
        .replace(
            new RegExp(`<p>FILEx${nonce}x(\\d+)x</p>\\n?|FILEx${nonce}x(\\d+)x`, "g"),
            (whole, alone: string | undefined, inline: string | undefined) => {
                const found = embedded[Number(alone ?? inline)];
                if (!found) return whole;
                return alone !== undefined
                    ? attachmentBlock(found.file, found.label)
                    : attachmentInline(found.file, found.label);
            },
        );

    return html.replace(pattern, (whole, n: string) => {
        const piece = math[Number(n)];
        return piece ? renderMath(piece) : whole;
    });
}

const escapeAttribute = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
