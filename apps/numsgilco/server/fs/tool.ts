// What the filesystem procedures share as MCP tools: the model reads each result's `text`,
// and is told once, when it connects, how notes map to files.
import type { ToolOption } from "@numsgil/framework/server";
import { COLOR_LIST } from "../blocks/svg-colors.ts";

/** A filesystem procedure's `tool` option: its description, and the result's `text` as what the model reads. */
export function fsTool(
    description: string,
    annotations?: ToolOption<unknown>["annotations"],
): ToolOption<{ text: string }> {
    return { description, ...(annotations ? { annotations } : {}), text: (result) => result.text };
}

/** The MCP server's instructions: the model reads them before any tool. */
export const FS_INSTRUCTIONS = `The user's notes on numsgil.co, served as Markdown files.

- Each of the user's spaces is a folder at the root: list_directory on "/" lists them.
- A note is "/<space>/<parents...>/<title>.md". A note with children is also a folder of the same name that holds them ("Start here.md" next to "Start here/").
- Titles are unique in a space, ignoring case, so a note is found by its file name even when the folders in its path are wrong. Titles cannot contain [ ] | # : / or \\.
- A file starts with YAML front matter: visibility (private: the owner and editors; members: everyone in the space; shared: the readers it is shared with), tags, and every other key is one of the note's properties (a list for a property with several values). A property's name is letters and digits, starting with a letter (hitPoints, not "Hit points"). Then the note's Markdown.
- Notes link to each other with [[Title]] or [[Title|label]]; renaming a note with move_file updates the links to it.
- [[spell:Fireball]] and [[feat:Power Attack]] link to the Pathfinder 1E rules (by name, or by the entry's key such as spell:fireball); ![[spell:Fireball]] alone on its line shows the whole entry. render_note shows embedded entries' text.
- ![[render:<id>]] alone on its line shows one of the user's images from generate (each render has its own id; list_renders finds them, get_render shows one), in a space the user owns; elsewhere, or once deleted, it shows a placeholder. render_note shows it as a Markdown image.
- A \`\`\`query block in a note lists other notes of its space (a Dataview-like language). read_file shows the query as written; render_note shows what it finds. query_notes runs a query of your own.
- A \`\`\`vars block defines a note's computed values and functions, one per line in the same language: "Speed = Level * 5", "drag(v, cd) = 0.5 * pow(v, 2) * cd" (a line starting with a space continues the one above, // starts a comment). Values read like properties everywhere (Speed, Owner.Speed, [[Snik]].Speed); functions are called drag(v, 0.3) in their note and [[Physics]].drag(v, 0.3) from others, and only see their arguments and their own note. A vars name cannot also be a property of the note, and saving refuses a block with a mistake. A vars block is code: on the page it shows nothing (only which of its values failed, if any), and render_note leaves it out. \`= expression\` in backticks shows a value in the text (\`= Speed\`, \`= [[Physics]].drag(12, 0.3)\`), computed in the note; render_note shows its value.
- \`\`\`meter and \`\`\`plot blocks draw values for people: "name: value" lines (the value is the rest of the line, no quotes needed), a meter with value, max and optionally min, warn, danger, label, unit (a blank line starts another meter), a plot with y (an expression in x), to, and optionally from, samples, min, max, title, xLabel, yLabel. A \`\`\`controls block puts inputs on the page that set the note's own properties for people to try values: property, then optionally kind (slider, the default, needs min and max; knob, the same; number; toggle, which writes true or false; select, with options: a, b, c), label, min, max, step, unit. render_note leaves meters, plots and controls out; write_file and edit_file list what fails in them. A query can also start with bars <value> or kanban <value>, <values...>.
- A \`\`\`svg block shows the drawing its content describes: one <svg> element, with a viewBox, well-formed as XML (&amp;, closed tags), and a <title> for its alt text. "\`\`\`svg 400" shows it 400 px wide; without a number its own width and height decide, else its viewBox; it is never wider than the note. It is shown as an image: scripts, links and external files do nothing, and the page's fonts do not reach it. The page can be dark or light, so color with the theme's variables, which follow it, as in fill="var(--accent)": ${COLOR_LIST}. currentColor is --fg; a shape or text with no fill is black, which the dark page hides, so always set one. For any other color, pick one that reads on both, or set it in a <style> with @media (prefers-color-scheme: light) for the light page. To show SVG source as code, use \`\`\`xml. render_note gives the block as written.
- Readers of a space can read only what is visible to them, and cannot change anything.`;
