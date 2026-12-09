import * as z from "zod";
import { queryTools } from "@/server/fs/queries.ts";
import { fsTool } from "@/server/fs/tool.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.render_note({ path })`, the MCP tool: a note's Markdown as its readers see it,
 * each ```query block replaced by its results, each ```vars block by its values, each `= value`
 * by its value and each rules embed by its text (server/fs/queries.ts).
 */
export default authed.query({
    input: z.object({
        path: z.string().describe('The note\'s file: "/<space>/.../<title>.md"'),
    }),
    handler: (ctx, input) => queryTools.renderNote(ctx.db, ctx.user, input.path),
    tool: fsTool(
        "Shows a note as its readers see it: its Markdown, with each ```query block replaced by what it finds (a table whose first column is each note's path), each ```vars block by a table of its names, formulas and values, each `= expression` code span by its value (— when it has none), and each embedded rules entry (![[spell:Fireball]] alone on its line) by its text. Without the front matter or the blocks as written (read_file has both). Use it to see what a note computes and lists; read_file to read or change the note itself.",
    ),
});
