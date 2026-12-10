import * as z from "zod";
import { debugSleep } from "@/server/debug-sleep.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `debug_sleep_task`: `debug_sleep` as an MCP task for clients that support them (it answers
 * at once with a task the client polls). Admins only, and temporary (server/debug-sleep.ts).
 */
export default authed.query({
    input: z.object({
        seconds: z.number().int().min(1).max(900).describe("How long to wait, in seconds (1 to 900)."),
        progress: z
            .boolean()
            .default(true)
            .describe("Whether to report progress while waiting (as the task's status message)."),
        every: z.number().int().min(1).max(60).default(10).describe("Seconds between progress reports."),
    }),
    handler: (ctx, input) => debugSleep(ctx, input),
    tool: {
        name: "debug_sleep_task",
        description:
            "A test tool for the server's owner: like debug_sleep, but runs as a background task when the client supports tasks. Use it only when the user asks to run the debug_sleep_task experiment.",
        task: true,
        text: (result) => result.text,
    },
});
