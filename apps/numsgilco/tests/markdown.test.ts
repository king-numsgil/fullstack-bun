// The note renderer: Markdown, [[links]] and math in, HTML a page can trust out.
import { expect, test } from "bun:test";
import { linkedTitles, renameLinks, renderMarkdown, type LinkTarget } from "../server/markdown.ts";

/** "Known" exists, "Hidden" is a note the reader cannot see, anything else is missing. */
function resolve(title: string): LinkTarget | null {
    if (title === "Known") return { href: "/spaces/1/notes/2", missing: false };
    if (title === "Hidden") return null;
    return { href: `/spaces/1/edit/new?title=${encodeURIComponent(title)}`, missing: true };
}
const render = (body: string) => renderMarkdown(body, resolve);

test("inline and display math become MathML", () => {
    expect(render("Energy $E = mc^2$ here")).toStartWith("<p>Energy <math><mrow><mi>E</mi>");
    const display = render("$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}$$");
    expect(display).toContain('<math display="block"');
    expect(display).toContain("<mfrac>");
});

test("wild physics survives: TeX backslashes are not eaten by Markdown escaping", () => {
    const html = render(
        "$$\\hat{H}\\psi = i\\hbar\\frac{\\partial}{\\partial t}\\psi, \\quad R_{\\mu\\nu} - \\tfrac12 R g_{\\mu\\nu} + \\Lambda g_{\\mu\\nu} = \\frac{8\\pi G}{c^4} T_{\\mu\\nu}$$",
    );
    expect(html).not.toContain("temml-error");
    for (const symbol of ["ℏ", "∂", "Λ", "μ", "ν"]) {
        expect(html).toContain(symbol);
    }
});

test("dollars in code, escaped dollars and prices stay text", () => {
    expect(render("Code `$x$` and\n\n```\n$y$\n```")).toBe(
        "<p>Code <code>$x$</code> and</p>\n<pre><code>$y$\n</code></pre>\n",
    );
    expect(render("Costs \\$5 and \\$6")).toBe("<p>Costs $5 and $6</p>\n");
    expect(render("$5 and $6")).toBe("<p>$5 and $6</p>\n");
});

test("a TeX mistake shows the source and the error, escaped", () => {
    const html = render("Bad $\\frac{1}{<b>$ tex");
    expect(html).toContain('class="temml-error"');
    expect(html).not.toContain("<b>");
});

test("raw HTML is escaped, never run", () => {
    const html = render("<script>alert(1)</script>\n\nhi <b onclick=x>b</b> <img src=x onerror=alert(1)>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<b ");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
});

test("only safe addresses survive in links and images", () => {
    const html = render(
        "[x](javascript:alert(1)) [X](JaVaScRiPt:alert(1)) [y](https://ok.example) ![i](data:image/png;base64,AA) [m](mailto:a@b.c) <javascript:alert(1)>",
    );
    expect(html.toLowerCase()).not.toContain('href="javascript:');
    // Not an autolink with that scheme: plain text.
    expect(html).toContain("&lt;javascript:alert(1)&gt;");
    expect(html).not.toContain("data:");
    expect(html).toContain('<a href="https://ok.example" target="_blank" rel="noopener">y</a>');
    expect(html).toContain('<a href="mailto:a@b.c">m</a>');
});

test("links to other sites open in a new tab; notes, the rules and relative links do not", () => {
    const html = render("[site](https://ok.example) https://auto.example [[Known]] [rel](/spaces/1)");
    expect(html).toContain('<a href="https://ok.example" target="_blank" rel="noopener">site</a>');
    expect(html).toContain('<a href="https://auto.example" target="_blank" rel="noopener">');
    expect(html).toContain('<a href="/spaces/1/notes/2" class="wikilink">Known</a>');
    expect(html).toContain('<a href="/spaces/1">rel</a>');
});

test("math inside an attribute goes back to its TeX", () => {
    expect(render('[$a$](https://x.example "$b$")')).toBe(
        '<p><a href="https://x.example" title="$b$" target="_blank" rel="noopener"><math><mi>a</mi></math></a></p>\n',
    );
});

test("[[links]] go to the note, to the page that creates it, or nowhere", () => {
    const html = render("[[Known]] [[Missing note]] [[Hidden]] [[Known|label]] [[Known#Section]]");
    expect(html).toContain('<a href="/spaces/1/notes/2" class="wikilink">Known</a>');
    expect(html).toContain(
        '<a href="/spaces/1/edit/new?title=Missing%20note" class="wikilink missing">Missing note</a>',
    );
    expect(html).toContain('<span class="wikilink unknown">Hidden</span>');
    expect(html).toContain('<a href="/spaces/1/notes/2" class="wikilink">label</a>');
    expect(html).toContain('<a href="/spaces/1/notes/2" class="wikilink">Known#Section</a>');
});

test("renameLinks: every way of linking follows the new title; code and other links stay", () => {
    const body = [
        "See [[Old king]], [[old KING|the king]], [[ Old king #Reign]] and [[Old king#Reign|his reign]].",
        "Not [[Old kingdom]] or [[Other]]. Inline `[[Old king]]` stays.",
        "```",
        "[[Old king]] in a fence stays",
        "```",
    ].join("\n");
    expect(renameLinks(body, "Old king", "Numsgil")).toBe(
        [
            "See [[Numsgil]], [[Numsgil|the king]], [[Numsgil#Reign]] and [[Numsgil#Reign|his reign]].",
            "Not [[Old kingdom]] or [[Other]]. Inline `[[Old king]]` stays.",
            "```",
            "[[Old king]] in a fence stays",
            "```",
        ].join("\n"),
    );
    expect(renameLinks("Nothing to do", "Old king", "Numsgil")).toBe("Nothing to do");
});

test("linkedTitles: each linked note once, sections and labels dropped, code ignored", () => {
    expect(linkedTitles("[[A]] [[a]] [[B#sec]] [[C|label]] `[[D]]`")).toEqual(["A", "B", "C"]);
});

test("in a table, [[target\\|label]] (Obsidian's escaped bar) is a labelled link, renders included", () => {
    const id = "01KC0000000000000000000000";
    const table = (cell: string) => `| a | b |\n| - | - |\n| ${cell} | text |`;
    const renders = new Map([
        [id, { id, url: "https://cdn.example/r.png", thumbUrl: "https://cdn.example/r.webp", width: 512, height: 512 }],
    ]);

    const note = render(table("[[Known\\|label]]"));
    expect(note).toContain('<td><a href="/spaces/1/notes/2" class="wikilink">label</a></td><td>text</td>');

    const link = renderMarkdown(table(`[[render:${id}\\|the red dress]]`), resolve, { renders });
    expect(link).toContain(`data-render="${id}"`);
    expect(link).toContain("<td>text</td>");

    const embed = renderMarkdown(table(`![[render:${id}\\|the red dress]]`), resolve, { renders });
    expect(embed).toContain('alt="the red dress"');
    expect(embed).not.toContain("render-missing");
    expect(embed).toContain("<td>text</td>");

    expect(linkedTitles(table("[[Known\\|label]]"))).toEqual(["Known"]);
    expect(renameLinks(table("[[Old king\\|the king]]"), "Old king", "Numsgil")).toBe(table("[[Numsgil\\|the king]]"));
});
