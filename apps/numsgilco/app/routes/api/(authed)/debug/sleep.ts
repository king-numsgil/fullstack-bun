import * as z from "zod";
import { debugSleep } from "@/server/debug-sleep.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `debug_sleep`, an MCP tool for an experiment (server/debug-sleep.ts): admins only, and
 * temporary.
 */
export default authed.query({
    input: z.object({
        seconds: z.number().int().min(1).max(900).describe("How long to wait, in seconds (1 to 900)."),
        progress: z
            .boolean()
            .default(true)
            .describe("Whether to send progress notifications while waiting (when the client asked for them)."),
        every: z.number().int().min(1).max(60).default(10).describe("Seconds between progress notifications."),
    }),
    handler: (ctx, input) => debugSleep(ctx, input),
    tool: {
        name: "debug_sleep",
        description:
            "A test tool for the server's owner: waits the given number of seconds, optionally sending progress notifications, then says how long it waited. Use it only when the user asks to run the debug_sleep experiment.",
        text: (result) => result.text,
    },
});
