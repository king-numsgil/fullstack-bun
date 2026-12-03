// Markdown constructs: the generic block syntax (app/markdown/blocks.ts) and what each
// construct renders (server/blocks/).
import { expect, test } from "bun:test";
import { findBlocks } from "../app/markdown/blocks.ts";
import { CONTAINERS, FENCES } from "../app/markdown/constructs.ts";
import { CONTAINER_NAMES, FENCE_NAMES } from "../server/blocks/index.ts";
import { linkedTitles, renderMarkdown, type LinkTarget } from "../server/markdown.ts";

const resolve = (title: string): LinkTarget | null =>
    title === "Known" ? { href: "/spaces/1/notes/2", missing: false } : null;
const render = (body: string) => renderMarkdown(body, resolve);
const NO_FENCES = new Set<string>();

test("containers: name, arguments, content, and nesting by colon count", () => {
    const source = [
        "Before",
        "::::columns",
        ":::column",
        "Left",
        ":::",
        ":::column",
        "Right",
        ":::",
        "::::",
        "After",
    ].join("\n");
    const [outer, ...others] = findBlocks(source, NO_FENCES);
    expect(others).toEqual([]);
    expect(outer).toMatchObject({ kind: "container", name: "columns", startLine: 1, endLine: 8 });
    expect(source.slice(outer!.from, outer!.to)).toStartWith("::::columns");
    expect(source.slice(outer!.from, outer!.to)).toEndWith("::::");
    const inner = findBlocks(outer!.content, NO_FENCES);
    expect(inner.map((block) => [block.name, block.content])).toEqual([
        ["column", "Left"],
        ["column", "Right"],
    ]);
});

test("containers: the same colon count nests in pairs; unclosed runs to the end; code is not parsed", () => {
    const same = findBlocks([":::aside", ":::infobox Facts", "x", ":::", "y", ":::", "z"].join("\n"), NO_FENCES);
    expect(same).toHaveLength(1);
    expect(same[0]!.content).toBe([":::infobox Facts", "x", ":::", "y"].join("\n"));

    const open = findBlocks(["text", ":::infobox", "still typing"].join("\n"), NO_FENCES);
    expect(open[0]).toMatchObject({ name: "infobox", content: "still typing", endLine: 2 });

    expect(findBlocks(["```", ":::infobox", "```"].join("\n"), NO_FENCES)).toEqual([]);
    expect(findBlocks("    :::infobox\n    x\n    :::", NO_FENCES)).toEqual([]);
});

test("callouts: type, fold, title, and content without the quote marks", () => {
    const [block] = findBlocks(
        ["> [!Warning]- Mind the gap", "> Line one", ">", "> Line **two**", "after"].join("\n"),
        NO_FENCES,
    );
    expect(block).toMatchObject({ kind: "callout", name: "warning", fold: "-", args: "Mind the gap", endLine: 3 });
    expect(block!.content).toBe("Line one\n\nLine **two**");
    // A plain blockquote is not one.
    expect(findBlocks("> just a quote", NO_FENCES)).toEqual([]);
});

test("named fences are blocks only when the name is a construct", () => {
    const source = ["```query", "from #character", "```", "```js", "x", "```"].join("\n");
    expect(findBlocks(source, NO_FENCES)).toEqual([]);
    const [block, ...rest] = findBlocks(source, new Set(["query"]));
    expect(rest).toEqual([]);
    expect(block).toMatchObject({ kind: "fence", name: "query", content: "from #character", endLine: 2 });
});

test("a callout renders with its tone and title, Markdown and links inside", () => {
    const html = render("> [!tip] Use **this**\n> See [[Known]] and $x^2$.");
    expect(html).toContain('<div class="callout" data-callout="tip" data-tone="accent">');
    expect(html).toContain('<p class="callout-title">Use <strong>this</strong></p>');
    expect(html).toContain('<a href="/spaces/1/notes/2" class="wikilink">Known</a>');
    expect(html).toContain("<math>");
    // No title: the type's name. Folded: a <details>, closed.
    expect(render("> [!faq]-\n> Body")).toContain(
        '<details class="callout" data-callout="faq" data-tone="gold"><summary class="callout-title">Faq</summary>',
    );
    expect(render("> [!note]+ Open\n> Body")).toContain('data-tone="sky" open><summary');
});

test("columns, tabs, infobox, aside, and a plain box for other names", () => {
    const columns = render(
        ["::::columns", ":::column", "**Left**", ":::", ":::column", "Right", ":::", "::::"].join("\n"),
    );
    expect(columns).toBe(
        '<div class="md-columns"><div class="md-column"><p><strong>Left</strong></p>\n</div><div class="md-column"><p>Right</p>\n</div></div>\n',
    );

    const tabs = render(["::::tabs", ":::tab One", "First", ":::", ":::tab", "Second", ":::", "::::"].join("\n"));
    expect(tabs.match(/type="radio"/g)).toHaveLength(2);
    expect(tabs.match(/ checked/g)).toHaveLength(1);
    expect(tabs).toContain(">One</label>");
    expect(tabs).toContain(">Tab 2</label>");
    // Each rendering gets its own radio group.
    const group = (html: string) => html.match(/name="([^"]+)"/)?.[1];
    expect(group(tabs)).not.toBe(group(render(["::::tabs", ":::tab A", "a", ":::", "::::"].join("\n"))));

    expect(render(":::infobox King *Numsgil*\nBorn: long ago\n:::")).toBe(
        '<aside class="md-infobox"><p class="md-infobox-title">King <em>Numsgil</em></p><p>Born: long ago</p>\n</aside>\n',
    );
    expect(render(":::aside\nA thought.\n:::")).toBe('<aside class="md-aside"><p>A thought.</p>\n</aside>\n');
    expect(render(":::Timeline <b>x</b>\nEvents\n:::")).toBe(
        '<div class="md-block md-block-timeline"><p class="md-block-title">&lt;b&gt;x&lt;/b&gt;</p><p>Events</p>\n</div>\n',
    );
});

test("text around blocks renders in order, and blocks nest", () => {
    const html = render(["Intro", ":::aside", "> [!note] Inner", "> Deep", ":::", "Outro"].join("\n"));
    expect(html).toBe(
        '<p>Intro</p>\n<aside class="md-aside"><div class="callout" data-callout="note" data-tone="sky"><p class="callout-title">Inner</p><div class="callout-body"><p>Deep</p>\n</div></div>\n</aside>\n<p>Outro</p>\n',
    );
});

test("what the author writes in a block's first line stays text", () => {
    const html = render(':::infobox <img src=x onerror="alert(1)">\nx\n:::\n> [!note] <script>alert(1)</script>');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
});

test("the editor suggests exactly the constructs the server renders", () => {
    // `column` and `tab` are parts of `columns` and `tabs`, rendered by them.
    const parts = ["column", "tab"];
    expect(
        CONTAINERS.map((c) => c.name)
            .filter((name) => !parts.includes(name))
            .sort(),
    ).toEqual([...CONTAINER_NAMES].sort());
    expect(FENCES.map((f) => f.name).sort()).toEqual([...FENCE_NAMES].sort());
});

test("links inside blocks count as links", () => {
    expect(linkedTitles(":::infobox\n[[A]]\n:::\n> [!note] [[B]]\n> [[C]]")).toEqual(["A", "B", "C"]);
});
