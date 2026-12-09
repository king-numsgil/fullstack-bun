import * as z from "zod";
import { queryTools } from "@/server/fs/queries.ts";
import { fsTool } from "@/server/fs/tool.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.query_notes({ path, query })`, the MCP tool: runs a query (the app's language,
 * docs/queries.md) in a space, or in a note, which it then reads as `this`.
 */
export default authed.query({
    input: z.object({
        path: z
            .string()
            .describe(
                'Where the query runs: a space ("/<space>"), or a note in it ("/<space>/.../<title>.md"), which the query can read as `this` and never lists',
            ),
        query: z
            .string()
            .max(10_000)
            .describe('The query, as inside a ```query block: "table Level, Class from #character where Level > 3"'),
    }),
    handler: (ctx, input) => queryTools.queryNotes(ctx.db, ctx.user, input.path, input.query),
    tool: fsTool(
        "Runs a query over a space's notes, as a ```query block in a note does: a Dataview-like language. `table <values> from <#tag or [[note]]> where <condition> sort <values> limit <n>`, every clause optional, in any order. Values are expressions: properties by name (hitPoints), file.title, file.tags, file.parent, file.createdAt, file.updatedAt, file.owner; arithmetic (+ - * / %); functions (round, min, max, sum, average, length, lower, upper, contains, startswith, endswith, replace, join, choice, default...); Owner.Faction (a field of the note a property names); [[Note]].Field; this.MinLevel (with a note's path). A note's ```vars values read like properties (Speed, Owner.Speed); its functions are called drag(v) from a query in that note, [[Physics]].drag(v) or Owner.drag(v) from anywhere. Text in double quotes; dates quoted. Answers a table, each note's path first (at most 200 rows).",
    ),
});
