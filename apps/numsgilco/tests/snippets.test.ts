// The editor's Insert menu templates (app/markdown/snippets.ts): each renders as what it says,
// selects the right placeholder, and wraps a selection.
import { expect, test } from "bun:test";
import { SNIPPETS } from "../app/markdown/snippets.ts";
import { renderMarkdown } from "../server/markdown.ts";

const snippet = (label: string) => {
    const found = SNIPPETS.find((s) => s.label === label);
    if (!found) throw new Error(`No snippet ${label}`);
    return found;
};
const render = (markdown: string) => renderMarkdown(markdown, () => null);
const selectedIn = ({ text, select }: { text: string; select: [number, number] }) => text.slice(...select);

test("every template renders as a construct or block, nothing left as syntax", () => {
    for (const s of SNIPPETS) {
        for (const selected of ["", "Some **chosen** text"]) {
            const html = render(s.insert(selected).text);
            expect(html, s.label).not.toContain(":::");
            expect(html, s.label).not.toContain("[!");
        }
    }
    expect(render(snippet("Warning").insert("").text)).toContain('data-callout="warning"');
    expect(render(snippet("3 columns").insert("").text).match(/class="md-column"/g)).toHaveLength(3);
    expect(render(snippet("Tabs").insert("").text)).toContain("md-tab-panel");
    expect(render(snippet("Folded").insert("").text)).toContain("<details");
    expect(render(snippet("Display math").insert("").text)).toContain('display="block"');
    expect(render(snippet("Table").insert("").text)).toContain("<table>");
});

test("what to type over first comes back selected", () => {
    expect(selectedIn(snippet("Tip").insert(""))).toBe("Tip");
    expect(selectedIn(snippet("2 columns").insert(""))).toBe("Left");
    expect(selectedIn(snippet("Infobox").insert(""))).toBe("Title");
    expect(selectedIn(snippet("Display math").insert(""))).toBe("E = mc^2");
});

test("a selection is wrapped: a callout's body, the first column, a tab's panel", () => {
    const callout = snippet("Note").insert("Line one\n\nLine two");
    expect(callout.text).toBe("> [!note] Note\n> Line one\n>\n> Line two");

    const columns = snippet("2 columns").insert("Mine");
    expect(columns.text).toBe("::::columns\n:::column\nMine\n:::\n:::column\nRight\n:::\n::::");
    // The next placeholder is the one to type over.
    expect(selectedIn(columns)).toBe("Right");

    expect(snippet("Tabs").insert("Panel").text).toContain(":::tab First\nPanel\n:::");
});
