// Notes' Markdown to HTML, on the server: Bun.markdown for the Markdown, Temml for the
// math (MathML, which browsers draw natively), HTMLRewriter for [[links]] and for unsafe
// addresses. The result goes into the page as HTML, so everything a note's author typed
// comes out escaped: raw HTML is off, and links and images keep safe addresses only.
import temml from "temml";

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
// Markdown pass, replaced by a token, rendered by Temml, and put back after.

interface MathPiece {
    tex: string;
    display: boolean;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** `$$...$$` (display) and `$...$` (inline) outside code, each replaced by `token(n)`. */
export function extractMath(source: string, token: (n: number) => string): { text: string; math: MathPiece[] } {
    const math: MathPiece[] = [];
    const out: string[] = [];
    let chunk: string[] = [];
    let fence: string | null = null;

    const flush = () => {
        if (chunk.length > 0) {
            out.push(replaceMath(chunk.join("\n"), math, token));
            chunk = [];
        }
    };

    for (const line of source.split("\n")) {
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
            flush();
            fence = open[1]!;
            out.push(line);
            continue;
        }
        chunk.push(line);
    }
    flush();
    return { text: out.join("\n"), math };
}

/** The math in a run of text outside fenced code; inline code spans are left alone. */
function replaceMath(text: string, math: MathPiece[], token: (n: number) => string): string {
    let result = "";
    let i = 0;
    while (i < text.length) {
        const char = text[i]!;
        if (char === "\\" && i + 1 < text.length) {
            // An escaped character, `\$` included: Markdown handles it.
            result += text.slice(i, i + 2);
            i += 2;
            continue;
        }
        if (char === "`") {
            // A code span runs to the next run of exactly as many backticks.
            let run = 1;
            while (text[i + run] === "`") run++;
            const ticks = "`".repeat(run);
            let end = text.indexOf(ticks, i + run);
            while (end !== -1 && text[end + run] === "`") {
                let next = end;
                while (text[next] === "`") next++;
                end = text.indexOf(ticks, next);
            }
            const stop = end === -1 ? i + run : end + run;
            result += text.slice(i, stop);
            i = stop;
            continue;
        }
        if (char === "$" && text[i + 1] === "$") {
            const end = text.indexOf("$$", i + 2);
            if (end !== -1 && text.slice(i + 2, end).trim() !== "") {
                result += token(math.length);
                math.push({ tex: text.slice(i + 2, end).trim(), display: true });
                i = end + 2;
                continue;
            }
        }
        if (char === "$") {
            const end = closingDollar(text, i + 1);
            if (end !== -1) {
                result += token(math.length);
                math.push({ tex: text.slice(i + 1, end), display: false });
                i = end + 1;
                continue;
            }
        }
        result += char;
        i++;
    }
    return result;
}

/**
 * Where inline math that opens at `start` closes, or -1. Pandoc's rule, so prices stay
 * prices: no space just inside either dollar, no digit right after the closing one, and
 * no blank line in between.
 */
function closingDollar(text: string, start: number): number {
    if (start >= text.length || /\s/.test(text[start]!)) {
        return -1;
    }
    for (let i = start; i < text.length; i++) {
        const char = text[i]!;
        if (char === "\\") {
            i++;
            continue;
        }
        if (char === "\n" && text[i + 1] === "\n") {
            return -1;
        }
        if (char === "$") {
            if (/\s/.test(text[i - 1]!) || /[0-9]/.test(text[i + 1] ?? "")) {
                return -1;
            }
            return i;
        }
    }
    return -1;
}

function renderMath(piece: MathPiece): string {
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
    const rewrite = (text: string) =>
        text.replace(WIKILINK, (whole, target: string, rest: string) =>
            target.trim().toLowerCase() === key ? `[[${to}${rest}]]` : whole,
        );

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

/**
 * A note's body as HTML. `resolve` maps each [[link]]'s title to where it goes; it is
 * called synchronously, so look the titles up first (`linkedTitles`).
 */
export function renderMarkdown(body: string, resolve: (title: string) => LinkTarget | null): string {
    // A token no note can contain: letters and digits only, so Markdown leaves it alone.
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const token = (n: number) => `MATHx${nonce}x${n}x`;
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
                if (!isSafeUrl(element.getAttribute("href") ?? "", ["http:", "https:", "mailto:"])) {
                    element.removeAttribute("href");
                }
            },
        })
        .on("img[src]", {
            element(element) {
                if (!isSafeUrl(element.getAttribute("src") ?? "", ["http:", "https:"])) {
                    element.removeAttribute("src");
                }
            },
        })
        .transform(Bun.markdown.html(text, MARKDOWN_OPTIONS));

    return html.replace(pattern, (whole, n: string) => {
        const piece = math[Number(n)];
        return piece ? renderMath(piece) : whole;
    });
}
