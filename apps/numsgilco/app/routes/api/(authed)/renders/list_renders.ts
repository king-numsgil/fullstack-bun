import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore, type CallWithRenders } from "@/server/renders/store.ts";
import { ulidSchema } from "@/server/ulid.ts";

/** How much of a prompt a line shows. */
const PROMPT_CHARS = 100;

/** One call on one line: its id, day, the start of its prompt, its renders' ids. */
function callLine(call: CallWithRenders): string {
    const prompt = call.prompt.replace(/\s+/g, " ").trim();
    const shown = prompt.length > PROMPT_CHARS ? `${prompt.slice(0, PROMPT_CHARS).trimEnd()}…` : prompt;
    const day = call.createdAt.toISOString().slice(0, 10);
    return `${call.id} ${day} · ${shown} · render${call.renders.length === 1 ? "" : "s"} ${call.renders.map((render) => render.id).join(", ")}`;
}

/**
 * `rpc.api.renders.list_renders({ ... })`, the MCP tool: the caller's calls, one line each,
 * newest first, paged with `before`. The details of one render are get_render's.
 */
export default authed.query({
    input: z.object({
        text: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe("Only calls whose prompt, negative prompt or model contains this, ignoring case"),
        date: z
            .string()
            .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "YYYY, YYYY-MM or YYYY-MM-DD")
            .optional()
            .describe("Only calls from this UTC day, month or year: YYYY-MM-DD, YYYY-MM or YYYY"),
        client: z
            .string()
            .max(253)
            .optional()
            .describe('Only calls from this client, by host (claude.ai); "" for calls made in the app itself'),
        before: ulidSchema.optional().describe("Only calls older than this call id: the next page"),
        limit: z.number().int().min(1).max(50).default(20).describe("At most this many calls"),
    }),
    handler: (ctx, input) => renderStore.list(ctx.db, ctx.user.id, input),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
    tool: {
        description:
            "Lists the user's image generation calls in their Gallery, newest first, one line each: the call's id, its day, the start of its prompt, and its renders' ids. Filter by text in the prompt, negative prompt or model, by date, and by client; page with before. For a render's full prompt, settings and the image itself, use get_render. Show a render in a note with ![[render:<id>]] alone on its line (in a space the user owns).",
        text: (result) => {
            if (result.calls.length === 0) return result.total === 0 ? "No renders found." : "No older calls.";
            const lines = result.calls.map(callLine);
            const last = result.calls.at(-1);
            if (result.older > 0 && last) {
                lines.push("", `${result.older} older: list_renders with before "${last.id}" (and the same filters).`);
            }
            return lines.join("\n");
        },
    },
});
