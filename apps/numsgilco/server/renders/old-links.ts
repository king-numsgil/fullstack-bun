// The one-off rewrite of the vault's links to md-mcp's render files into links to the renders
// imported from them (old-import.ts): `[[<job>-<n>.png|label]]` becomes `[[render:<id>|label]]`,
// and `![[<job>-<n>.png]]` becomes `![[render:<id>]]`. The file is the render of position n - 1
// in the call of TAMS job <job>. The script is scripts/convert-render-links.ts.
import { rewriteLinks } from "@/server/markdown.ts";

/** "<job>-<n>.png" to the render's id. */
export type RenderFiles = ReadonlyMap<string, string>;

/** A link or embed of a render file, any folder before it: the file, then the label as written (`\|` in tables). */
const FILE_LINK = /!?\[\[(?:[^\]|#\n]*\/)?(\d+-\d+\.png)((?:\\?\|[^\]\n]*)?)\]\]/g;

export interface ConvertedNote {
    text: string;
    converted: number;
    /** Files the map does not have, each with its line: left as written. */
    missing: { file: string; line: number }[];
}

/**
 * `text` with each link and embed of a render file that `files` knows turned into one of its
 * render, outside code. A link keeps its label; an embed drops a width (`|300`: notes have no
 * size), keeping any other label as the picture's alt text.
 */
export function convertRenderLinks(text: string, files: RenderFiles): ConvertedNote {
    let converted = 0;
    const unknown = new Set<string>();
    const result = rewriteLinks(
        text,
        (whole, file, rest) => {
            const id = files.get(file);
            if (!id) {
                unknown.add(file);
                return whole;
            }
            converted++;
            const embed = whole.startsWith("!");
            const label = embed && /^\\?\|\s*\d+(x\d+)?\s*$/.test(rest) ? "" : rest;
            return `${embed ? "!" : ""}[[render:${id}${label}]]`;
        },
        FILE_LINK,
    );
    // Where the files left as written are, for the report (code mentioning them included).
    const missing: ConvertedNote["missing"] = [];
    result.split("\n").forEach((line, index) => {
        for (const file of unknown) {
            if (line.includes(file)) missing.push({ file, line: index + 1 });
        }
    });
    return { text: result, converted, missing };
}
