// Notes' Markdown to HTML, on the server: Bun.markdown for the Markdown, Temml for the
// math (MathML, which browsers draw natively), HTMLRewriter for [[links]] and for unsafe
// addresses. The result goes into the page as HTML, so everything a note's author typed
// comes out escaped: raw HTML is off, and links and images keep safe addresses only.
import temml from "temml";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { replaceInlineValues } from "@/app/markdown/inline-values.ts";
import { extractMath, type MathRange } from "@/app/markdown/math.ts";
import { isRulesTarget, rulesHref, rulesLookup, rulesTarget, type RulesTarget } from "@/app/markdown/rules-links.ts";
import { attachmentBlock, attachmentInline, sizeNote, type Attachment, type Attachments } from "./attachments.ts";
import { FENCE_NAMES, rendererFor } from "./blocks/index.ts";
import type { BlockContext } from "./blocks/types.ts";
import { highlight } from "./highlight.ts";
import { blockKey, COMPUTED_FENCES, type BodyOutcomes, type ValueOutcome } from "@/app/markdown/compute/outcomes.ts";
import { valueHtml } from "@/app/markdown/compute/outputs.ts";
import { markComputed, type ComputedKind } from "@/app/markdown/compute/redraw.ts";
import type { RulesEntries, RulesEntry } from "./rules/links.ts";
import { renderTarget } from "@/app/markdown/render-links.ts";
import type { NoteRender, NoteRenders } from "./renders/embeds.ts";

/**
 * What a body needs from the database to render, fetched before (rendering is synchronous):
 * `loadRenderData` in server/render.ts. Missing parts render as if the body had none.
 */
export interface RenderData {
    /** What its ```query blocks, `= values` and computed constructs gave (`computeBody`). */
    computed?: Omit<BodyOutcomes, "notices" | "titles"> & { titles?: BodyOutcomes["titles"] };
    /** The attachments it names, by address. */
    attachments?: Attachments;
    /** The rules entries it links to or embeds, by `rulesLookup` (server/rules/links.ts). */
    rules?: RulesEntries;
    /** The renders it shows that its space may show, by id (server/renders/embeds.ts). */
    renders?: NoteRenders;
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

/** Every [[link]]'s target in a body, as written (deduplicated ignoring case), embeds included. */
function linkTargets(body: string): string[] {
    const html = Bun.markdown.html(extractMath(body, () => "").text, MARKDOWN_OPTIONS);
    const targets = new Map<string, string>();
    new HTMLRewriter()
        .on("x-wikilink", {
            element(element) {
                const target = linkTitle(decodeEntities(element.getAttribute("data-target") ?? ""));
                if (target !== "" && !targets.has(target.toLowerCase())) {
                    targets.set(target.toLowerCase(), target);
                }
            },
        })
        .transform(html);
    return [...targets.values()];
}

/** The titles of the notes a body links to, as written (deduplicated ignoring case). */
export function linkedTitles(body: string): string[] {
    return linkTargets(body).filter((target) => !isRulesTarget(target));
}

/** The rules entries a body links to or embeds ([[spell:Fireball]]), each once. */
export function linkedRules(body: string): RulesTarget[] {
    return linkTargets(body).flatMap((target) => rulesTarget(target) ?? []);
}

/** The renders a body links to or shows ([[render:<id>]]), each once, by id. */
export function linkedRenders(body: string): string[] {
    return [...new Set(linkTargets(body).flatMap((target) => renderTarget(target) ?? []))];
}

/** The rules entries a body embeds (![[spell:Fireball]]), outside code, each once (lookup keys). */
export function embeddedRules(body: string): string[] {
    const found = new Set<string>();
    rewriteLinks(
        extractMath(body, () => "").text,
        (whole, target) => {
            const rules = rulesTarget(target);
            if (rules) found.add(rulesLookup(rules));
            return whole;
        },
        EMBED,
    );
    return [...found];
}

/**
 * `[[target]]`, `[[target#section]]`, `[[target|label]]`: the target, then the rest as written.
 * In a table the bar is escaped (`[[target\|label]]`, as in Obsidian; Bun.markdown reads it so
 * there): the `\` goes with the rest, never the target (titles cannot hold one).
 */
const WIKILINK = /\[\[([^\]|#]*?)((?:#[^\]|]*?)?(?:\\?\|[^\]]*)?)\]\]/g;
/** `![[target]]`, with a section or label like a link: an embed. */
const EMBED = /!\[\[([^\]|#]*?)((?:#[^\]|]*?)?(?:\\?\|[^\]]*)?)\]\]/g;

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
        // Links to the rules are for everyone (the rules are public).
        if (target.trim() === "" || isRulesTarget(target) || visible(target.trim())) {
            return whole;
        }
        const bar = rest.indexOf("|");
        return bar === -1 ? target.trim() : rest.slice(bar + 1);
    });
}

/**
 * `body` with each embed of the rules alone on its line (after any `>` of a callout) replaced
 * by the entry as Markdown, quoted like its line; elsewhere an embed becomes a link. For the
 * MCP's render_note, which shows a note as its readers see it. Embeds it cannot show stay as written.
 */
export function expandRulesEmbeds(body: string, rules: RulesEntries): string {
    const embeds: { whole: string; target: string; rest: string; entry: RulesEntry }[] = [];
    // A marker no note contains, for the line pass below.
    const marker = (n: number) => `\u0000${n}\u0000`;
    const marked = rewriteLinks(
        body,
        (whole, target, rest) => {
            const entry = findEntry(rules, target);
            return entry ? marker(embeds.push({ whole, target, rest, entry }) - 1) : whole;
        },
        EMBED,
    );
    if (embeds.length === 0) return body;
    return marked
        .split("\n")
        .map((line) => {
            const alone = line.match(/^([\s>]*)\u0000(\d+)\u0000\s*$/);
            const embed = alone ? embeds[Number(alone[2])] : undefined;
            if (alone && embed?.entry.markdown) {
                const prefix = alone[1]!;
                const quote = prefix.trimEnd();
                return embed.entry.markdown
                    .split("\n")
                    .map((text) => (text === "" ? quote : prefix + text))
                    .join("\n");
            }
            return line.replace(/\u0000(\d+)\u0000/g, (whole, n: string) => {
                const found = embeds[Number(n)];
                return found ? `[[${found.target}${found.rest}]]` : whole;
            });
        })
        .join("\n");
}

/**
 * `body` with each render it shows (![[render:<id>]]) as a Markdown image of the original,
 * and each one it cannot show as "(render unavailable)". For the MCP's render_note.
 */
export function expandRenderEmbeds(body: string, renders: NoteRenders): string {
    return rewriteLinks(
        body,
        (whole, target, rest) => {
            const id = renderTarget(target);
            if (!id) return whole;
            const render = renders.get(id);
            if (!render) return "(render unavailable)";
            const bar = rest.indexOf("|");
            const label = bar === -1 ? "Render" : rest.slice(bar + 1).replace(/[[\]]/g, "");
            return `![${label}](${render.url})`;
        },
        EMBED,
    );
}

/**
 * Rewrites each [[link]] (or each match of `pattern`, the same shape) outside code: `change` gets
 * the link, its target and the rest as written.
 */
export function rewriteLinks(
    body: string,
    change: (whole: string, target: string, rest: string) => string,
    pattern: RegExp = WIKILINK,
): string {
    const rewrite = (text: string) =>
        text.replace(pattern, (whole: string, target: string, rest: string) => change(whole, target, rest));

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
    const computed: NonNullable<RenderData["computed"]> = data.computed ?? {
        queries: new Map(),
        inline: new Map(),
        blocks: new Map(),
    };
    const titles = computed.titles ?? new Set<string>();
    // With controls, the browser recomputes the page: each computed part is marked with its
    // source, unless that source names a note the reader may not see (its title would show
    // in the page): such a part keeps what the server computed.
    const live = [...computed.blocks.values()].some((outcome) => outcome.kind === "controls");
    const markable = (source: string) =>
        live &&
        [...source.matchAll(WIKILINK)].every(([, target = ""]) => {
            const title = target.trim();
            return isRulesTarget(title) || titles.has(title.toLowerCase());
        });
    const found: Found = {
        resolve,
        attachments: data.attachments ?? new Map(),
        rules: data.rules ?? new Map(),
        renders: data.renders ?? new Map(),
        values: computed.inline,
        markable,
    };
    const run = crypto.randomUUID().slice(0, 8);
    let ids = 0;

    const renderAt = (source: string, depth: number): string => {
        const blocks = depth >= MAX_DEPTH ? [] : findBlocks(source, FENCE_NAMES);
        if (blocks.length === 0) {
            return renderPlain(source, found);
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
            query: (source) => computed.queries.get(source),
            computed: (name, content) => computed.blocks.get(blockKey(name, content)),
        };
        // Letters and digits only, so Markdown leaves the token alone.
        const nonce = crypto.randomUUID().replaceAll("-", "");
        const parts: string[] = [];
        let text = "";
        let at = 0;
        blocks.forEach((block, n) => {
            text += `${source.slice(at, block.from)}\n\nBLOCKx${nonce}x${n}x\n\n`;
            at = block.to;
            const html = rendererFor(block).render(block, ctx);
            const marked = block.kind === "fence" && COMPUTED_FENCES.has(block.name) && markable(block.content);
            parts.push(marked ? markComputed(block.name as ComputedKind, block.content, html) : html);
        });
        text += source.slice(at);
        return renderPlain(text, found).replace(
            new RegExp(`<p>BLOCKx${nonce}x(\\d+)x</p>\\n?|BLOCKx${nonce}x(\\d+)x`, "g"),
            (_whole, inParagraph: string | undefined, bare: string | undefined) =>
                parts[Number(inParagraph ?? bare)] ?? "",
        );
    };
    return renderAt(body, 0);
}

/** A fenced code block as Bun.markdown writes it: its language, then its escaped text. */
const CODE_BLOCK = /<pre><code(?: class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g;

/** What renderPlain looks [[links]], attachments, the rules and `= values` up in. */
interface Found {
    resolve: (title: string) => LinkTarget | null;
    attachments: Attachments;
    rules: RulesEntries;
    renders: NoteRenders;
    values: ReadonlyMap<string, ValueOutcome>;
    /** Whether a `= value` is marked for the browser to recompute (a page with controls, no hidden note named). */
    markable: (source: string) => boolean;
}

/** A link to the rules that names no entry, or a kind the rules do not have: its text, unlinked. */
const unknownLink = (text: string) => `<span class="wikilink unknown">${escapeText(text)}</span>`;

/**
 * Embeds of the rules (![[spell:Fireball]]) outside code, each replaced by `token(n)`; links to the
 * rules without a label get the entry's name as one ([[spell:fireball]] shows "Fireball").
 */
function prepareRules(text: string, rules: RulesEntries, token: (n: number) => string) {
    const embeds: { target: string; label: string | null }[] = [];
    const withTokens = rewriteLinks(
        text,
        (whole, target, rest) => {
            if (!rulesTarget(target)) return whole;
            const bar = rest.indexOf("|");
            return token(embeds.push({ target: target.trim(), label: bar === -1 ? null : rest.slice(bar + 1) }) - 1);
        },
        EMBED,
    );
    const labelled = rewriteLinks(withTokens, (whole, target, rest) => {
        const entry = findEntry(rules, target);
        return entry && !rest.includes("|") ? `[[${target}${rest}|${entry.name}]]` : whole;
    });
    return { text: labelled, embeds };
}

/** Lucide's image-off icon, for the placeholder of a render a note cannot show. */
const IMAGE_OFF =
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="22" y1="2" y2="22"/><path d="M10.41 10.41a2 2 0 1 1-2.83-2.83"/><line x1="13.5" x2="6" y1="13.5" y2="21"/><line x1="18" x2="21" y1="12" y2="15"/><path d="M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59"/><path d="M21 15V5a2 2 0 0 0-2-2H9"/></svg>';

/**
 * A render in a note: its thumbnail, a link to the original (the note page opens it in the
 * lightbox; without script it opens in a new tab). A render the note cannot show (deleted,
 * not its space owner's) is a placeholder that does not say why.
 */
function renderHtml(render: NoteRender | undefined, label: string, block: boolean): string {
    if (!render) {
        const tag = block ? "p" : "span";
        return `<${tag} class="render-missing">${IMAGE_OFF}<span>Render unavailable</span></${tag}>${block ? "\n" : ""}`;
    }
    // The thumbnail's own size (at most 512 px on a side), so it is never stretched.
    const scale = Math.min(1, 512 / Math.max(render.width, render.height));
    const image =
        `<img src="${escapeAttribute(render.thumbUrl)}" alt="${escapeAttribute(label || "Render")}" ` +
        `width="${Math.round(render.width * scale)}" height="${Math.round(render.height * scale)}" loading="lazy">`;
    const link = `<a class="render-open${block ? "" : " render-inline"}" href="${escapeAttribute(render.url)}" target="_blank" rel="noopener" data-render="${render.id}">${image}</a>`;
    return block ? `<figure class="render-embed">${link}</figure>\n` : link;
}

/** Embeds of renders (![[render:<id>]]) outside code, each replaced by `token(n)`. */
function prepareRenders(text: string, token: (n: number) => string) {
    const embeds: { id: string; label: string }[] = [];
    const withTokens = rewriteLinks(
        text,
        (whole, target, rest) => {
            const id = renderTarget(target);
            if (!id) return whole;
            const bar = rest.indexOf("|");
            return token(embeds.push({ id, label: bar === -1 ? "" : rest.slice(bar + 1) }) - 1);
        },
        EMBED,
    );
    return { text: withTokens, embeds };
}

/** The rules entry a link's target names, if it names one that exists. */
function findEntry(rules: RulesEntries, target: string): RulesEntry | undefined {
    const parsed = rulesTarget(target.trim());
    return parsed ? rules.get(rulesLookup(parsed)) : undefined;
}

/** Markdown with [[links]], math, attachments and colored code, without blocks. */
function renderPlain(body: string, { resolve, attachments, rules, renders, values, markable }: Found): string {
    // A token no note can contain: letters and digits only, so Markdown leaves it alone.
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const token = (n: number) => `MATHx${nonce}x${n}x`;
    // Attachments written as images: each becomes a token, then a block when it is alone in
    // its paragraph, else a link.
    const embedded: { file: Attachment; label: string }[] = [];
    const extracted = extractMath(body, token);
    const math = extracted.math;
    // Embeds of renders, likewise: a figure when alone in its paragraph, else an inline picture.
    const shownRenders = prepareRenders(extracted.text, (n) => `RENDERx${nonce}x${n}x`);
    // Embeds of the rules, likewise: the entry when alone in its paragraph, else a link.
    const prepared = prepareRules(shownRenders.text, rules, (n) => `RULESx${nonce}x${n}x`);
    // `= values` computed before rendering: each becomes a token, then its value. Those not
    // computed (no data) stay code.
    const shown: string[] = [];
    const text = replaceInlineValues(prepared.text, (source, whole) => {
        const outcome = values.get(source);
        if (!outcome) return whole;
        const html = valueHtml(source, outcome);
        return `VALUEx${nonce}x${shown.push(markable(source) ? markComputed("value", source, html) : html) - 1}x`;
    });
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
                element.removeAttribute("data-target");
                // [[render:<id>]]: a link to the render, opened in the lightbox like an embed.
                const renderId = renderTarget(title);
                if (renderId) {
                    const render = renders.get(renderId);
                    if (render) {
                        element.tagName = "a";
                        element.setAttribute("href", render.url);
                        element.setAttribute("class", "wikilink render-open");
                        element.setAttribute("target", "_blank");
                        element.setAttribute("rel", "noopener");
                        element.setAttribute("data-render", render.id);
                    } else {
                        element.tagName = "span";
                        element.setAttribute("class", "wikilink unknown");
                    }
                    return;
                }
                if (isRulesTarget(title)) {
                    const entry = findEntry(rules, title);
                    if (entry) {
                        element.tagName = "a";
                        element.setAttribute("href", rulesHref(entry.kind, entry.id));
                        element.setAttribute("class", "wikilink rules");
                    } else {
                        element.tagName = "span";
                        element.setAttribute("class", "wikilink unknown");
                    }
                    return;
                }
                const target = title === "" ? null : resolve(title);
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
                } else if (/^https?:/i.test(decodeEntities(href).trim())) {
                    // Another site: a new tab, so the note stays open (the app's own links are relative).
                    element.setAttribute("target", "_blank");
                    element.setAttribute("rel", "noopener");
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
        )
        .replace(
            new RegExp(`<p>RENDERx${nonce}x(\\d+)x</p>\\n?|RENDERx${nonce}x(\\d+)x`, "g"),
            (whole, alone: string | undefined, inline: string | undefined) => {
                const embed = shownRenders.embeds[Number(alone ?? inline)];
                if (!embed) return whole;
                return renderHtml(renders.get(embed.id), asTex(embed.label).trim(), alone !== undefined);
            },
        )
        .replace(
            new RegExp(`<p>RULESx${nonce}x(\\d+)x</p>\\n?|RULESx${nonce}x(\\d+)x`, "g"),
            (whole, alone: string | undefined, inline: string | undefined) => {
                const embed = prepared.embeds[Number(alone ?? inline)];
                if (!embed) return whole;
                const entry = findEntry(rules, embed.target);
                const label = asTex(embed.label ?? "").trim();
                if (!entry) {
                    const shown = unknownLink(label || embed.target);
                    return alone !== undefined ? `<p>${shown}</p>\n` : shown;
                }
                if (alone !== undefined && entry.card !== null) {
                    return entry.card;
                }
                const link = `<a href="${escapeAttribute(rulesHref(entry.kind, entry.id))}" class="wikilink rules">${escapeText(label || entry.name)}</a>`;
                return alone !== undefined ? `<p>${link}</p>\n` : link;
            },
        );

    return html
        .replace(pattern, (whole, n: string) => {
            const piece = math[Number(n)];
            return piece ? renderMath(piece) : whole;
        })
        .replace(new RegExp(`VALUEx${nonce}x(\\d+)x`, "g"), (whole, n: string) => shown[Number(n)] ?? whole);
}

const escapeAttribute = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const escapeText = escapeAttribute;
