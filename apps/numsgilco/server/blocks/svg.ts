// ```svg 400        A drawing, from its SVG source; the number, optional, is its width in pixels.
// <svg ...>...</svg>
// ```
//
// Shown as an <img> with the source in its address, never as part of the page: a browser runs
// no script in an SVG image and loads nothing it names, so the source needs no sanitizing. The
// drawing sees none of the page's styles either, so it is given the theme's colors
// (svg-colors.ts).
import { mistakeHtml } from "@/app/markdown/compute/html.ts";
import { colorStyle } from "./svg-colors.ts";
import { escapeHtml, type BlockRenderer } from "./types.ts";

/** What may come before the <svg> element, left out of the image: the XML declaration, comments, a doctype. */
const PROLOG: readonly [open: string, close: string][] = [
    ["<?", "?>"],
    ["<!--", "-->"],
    ["<!", ">"],
];

/** An <svg> opening tag; a `>` inside a quoted value does not end it. */
const ROOT_TAG = /<svg(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>/y;

/** The source from its <svg> element on, and that element's opening tag; null when it holds none. */
function findRoot(source: string): { tag: string; rest: string } | null {
    let at = 0;
    for (;;) {
        while (/\s/.test(source[at] ?? "")) at++;
        const skipped = PROLOG.find(([open]) => source.startsWith(open, at));
        if (!skipped) break;
        const end = source.indexOf(skipped[1], at + skipped[0].length);
        if (end === -1) return null;
        at = end + skipped[1].length;
    }
    ROOT_TAG.lastIndex = at;
    const tag = ROOT_TAG.exec(source)?.[0];
    return tag === undefined ? null : { tag, rest: source.slice(at + tag.length) };
}

function attribute(tag: string, name: string): string | null {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
    return match ? (match[1] ?? match[2] ?? "") : null;
}

/** CSS pixels per unit; other units (%, em) depend on where the drawing is, so they give no size. */
const PIXELS: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

/** A length in pixels, or null when it has none of its own. */
function pixels(length: string | null): number | null {
    const match = length?.trim().match(/^(\d+(?:\.\d+)?|\.\d+)([a-z]*)$/);
    const value = match ? Number(match[1]) * (PIXELS[match[2]!] ?? 0) : 0;
    return value > 0 ? value : null;
}

interface Size {
    width: number;
    height: number;
}

/** The viewBox's width and height, when both are positive. */
function viewBoxSize(tag: string): Size | null {
    const [, , width = 0, height = 0] = (attribute(tag, "viewBox") ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * The size to show the drawing at: the fence's width, else the <svg>'s own `width` and
 * `height`, else its viewBox's. The height follows from the drawing's proportions. Null when
 * the source gives no proportions.
 */
function shownSize(asked: number | null, width: number | null, height: number | null, box: Size | null): Size | null {
    const ratio = width && height ? height / width : box ? box.height / box.width : null;
    if (ratio === null) return null;
    const shown = asked ?? width ?? (height ? height / ratio : box!.width);
    return { width: shown, height: shown * ratio };
}

/** The <svg>'s own <title>, as the image's alt text. Its `&` are already escaped, as XML needs. */
function altText(rest: string): string {
    const title = rest.match(/<title(?:\s[^>]*)?>([^<]*)<\/title>/)?.[1]?.trim();
    return title ? title.replace(/[<>"']/g, escapeHtml) : "Drawing";
}

export const svg: BlockRenderer = {
    render(block) {
        const root = findRoot(block.content);
        if (!root) {
            return mistakeHtml("This drawing cannot be shown", ["An svg block holds one <svg> element"]);
        }
        const { tag, rest } = root;
        const width = pixels(attribute(tag, "width"));
        const height = pixels(attribute(tag, "height"));
        const box = viewBoxSize(tag);
        const asked = pixels(block.args);

        // What an SVG file needs and inline SVG does not, so often missing: its namespaces, and
        // a viewBox, without which it is cropped instead of scaled.
        let added = "";
        if (attribute(tag, "xmlns") === null) added += ' xmlns="http://www.w3.org/2000/svg"';
        if (rest.includes("xlink:") && attribute(tag, "xmlns:xlink") === null) {
            added += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
        }
        if (attribute(tag, "viewBox") === null && width && height) added += ` viewBox="0 0 ${width} ${height}"`;
        // An empty element (`<svg/>`) has no inside to put the colors in.
        const colors = tag.endsWith("/>") ? "" : colorStyle({ text: attribute(tag, "color") === null });
        const source = `<svg${added}${tag.slice("<svg".length)}${colors}${rest}`;

        const size = shownSize(asked, width, height, box);
        const shownWidth = size?.width ?? asked;
        const attributes =
            (shownWidth ? ` width="${Math.max(1, Math.round(shownWidth))}"` : "") +
            (size ? ` height="${Math.max(1, Math.round(size.height))}"` : "");
        const address = `data:image/svg+xml;base64,${Buffer.from(source).toString("base64")}`;
        return `<img class="md-svg" src="${address}" alt="${altText(rest)}"${attributes}>\n`;
    },
};
