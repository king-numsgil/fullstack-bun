import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore, type CallWithRenders } from "@/server/renders/store.ts";

/** One call as list_renders shows it to the model. */
function callText(call: CallWithRenders): string {
    const when = call.createdAt.toISOString().replace("T", " ").slice(0, 16);
    return [
        `call ${call.id} (${when} UTC${call.clientHost ? `, from ${call.clientHost}` : ""})`,
        `  model: ${call.model}`,
        `  prompt: ${call.prompt.replace(/\s*\n\s*/g, " ")}`,
        ...(call.negativePrompt ? [`  negative prompt: ${call.negativePrompt.replace(/\s*\n\s*/g, " ")}`] : []),
        `  settings: ${JSON.stringify(call.params)}`,
        ...call.renders.map(
            (render) =>
                `  render ${render.id}: ${render.width}x${render.height}, seed ${render.seed ?? "unknown"}, ${render.url}`,
        ),
    ].join("\n");
}

/**
 * `rpc.api.renders.list({ ... })`: the caller's finished calls and their renders, newest
 * first, for the Gallery; also the MCP tool list_renders.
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
        limit: z.number().int().min(1).max(500).default(20).describe("At most this many calls"),
    }),
    handler: (ctx, input) => renderStore.list(ctx.db, ctx.user.id, input),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
    tool: {
        name: "list_renders",
        description:
            "Lists the user's image generation calls in their Gallery, newest first: when, from which client, the model, prompt and settings, and each render's id, size, seed and address. Filter by text in the prompt, negative prompt or model, by date, and by client. Show a render in a note with ![[render:<id>]] alone on its line (in a space the user owns).",
        text: (result) => {
            if (result.total === 0) return "No renders found.";
            const shown = result.calls.length;
            const header = `${result.total} call${result.total === 1 ? "" : "s"}${result.total > shown ? `, showing the newest ${shown}` : ""}:`;
            return [header, ...result.calls.map(callText)].join("\n\n");
        },
    },
});
