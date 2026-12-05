// The rules' text, as HTML for the pages. The codex writes Markdown (*spell names*, **bold**
// labels, tables, lists) with single newlines meant as line breaks, as on the source pages.
// The old app rendered it in the browser with react-markdown; here the server does it once.

/** One block of a spell's or feat's text: its heading (none for a spell's description) and HTML. */
export interface ProseSection {
    label: string | null;
    html: string;
}

const OPTIONS = {
    // Raw HTML in the codex shows as text, as it did in the old app.
    noHtmlBlocks: true,
    noHtmlSpans: true,
} as const;

/**
 * Single newlines in a paragraph as line breaks. Bun's `hardSoftBreaks` option does nothing in
 * Bun 1.4.5 (measured): the newline stays in the text. Paragraphs never nest, and only text
 * sits in one, so the newlines inside are the soft breaks.
 */
const hardBreaks = (html: string): string =>
    html.replace(/<p>([\s\S]*?)<\/p>/g, (_whole, inner: string) => `<p>${inner.replace(/\n/g, "<br />\n")}</p>`);

/** `text` as HTML. Links open on their site in a new tab; anything but http(s) loses its href. */
export function proseHtml(text: string): string {
    return new HTMLRewriter()
        .on("a", {
            element(link) {
                if (/^https?:\/\//i.test(link.getAttribute("href") ?? "")) {
                    link.setAttribute("target", "_blank");
                    link.setAttribute("rel", "noreferrer");
                } else {
                    link.removeAttribute("href");
                }
            },
        })
        .transform(hardBreaks(Bun.markdown.html(text, OPTIONS)));
}

/** The sections that have text, rendered, in the order given. */
export function proseSections(sections: [label: string | null, text: string | null | undefined][]): ProseSection[] {
    return sections.flatMap(([label, text]) => (text?.trim() ? [{ label, html: proseHtml(text) }] : []));
}
