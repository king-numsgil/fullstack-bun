// The one-off rewrite of the vault's links to render files (server/renders/old-links.ts).
import { expect, test } from "bun:test";
import { convertRenderLinks } from "../server/renders/old-links.ts";

const RED = "01KC0000000000000000000001";
const ROBE = "01KC0000000000000000000002";
const files = new Map([
    ["1071430683039115519-1.png", RED],
    ["1071382963804996720-2.png", ROBE],
]);

test("links keep their label, embeds drop a width, tables keep their escaped bar", () => {
    const body = [
        "- [[1071430683039115519-1.png|The red dress]]: perfect.",
        "![[1071382963804996720-2.png|300]]",
        "![[1071382963804996720-2.png|In the robe]]",
        "| [[1071430683039115519-1.png\\|Dark +1.0]] | text |",
        "[[image-gen/renders/1071430683039115519-1.png]] and [[Some note]]",
    ].join("\n");
    const result = convertRenderLinks(body, files);
    expect(result.text).toBe(
        [
            `- [[render:${RED}|The red dress]]: perfect.`,
            `![[render:${ROBE}]]`,
            `![[render:${ROBE}|In the robe]]`,
            `| [[render:${RED}\\|Dark +1.0]] | text |`,
            `[[render:${RED}]] and [[Some note]]`,
        ].join("\n"),
    );
    expect(result.converted).toBe(5);
    expect(result.missing).toEqual([]);
});

test("code stays as written; files without a render are left and listed by line", () => {
    const body = [
        "Inline `[[1071430683039115519-1.png]]` stays.",
        "```",
        "[[1071430683039115519-1.png]]",
        "```",
        "[[999-1.png|gone]]",
    ].join("\n");
    const result = convertRenderLinks(body, files);
    expect(result.text).toBe(body);
    expect(result.converted).toBe(0);
    expect(result.missing).toEqual([{ file: "999-1.png", line: 5 }]);
});
