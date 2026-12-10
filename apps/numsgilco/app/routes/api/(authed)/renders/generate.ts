import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { answerFor, callTool } from "@/server/renders/answer.ts";
import { renderStore } from "@/server/renders/store.ts";
import { UPSCALERS } from "@/server/renders/tams.ts";
import { ulidSchema } from "@/server/ulid.ts";

/** How long a call that is not a task waits for its renders: under Claude's 230 s limit on a call. */
const CALL_WAIT_MS = 200_000;
/** A task waits as long as the job may take (the runner gives up at 30 minutes). */
const TASK_WAIT_MS = 31 * 60 * 1000;

const weighted = z.object({
    model: z.string().regex(/^\d+$/, "A Tensor.Art model id").describe("Tensor.Art model ID (from the model page URL)"),
    weight: z.number().min(-5).max(5).default(1).describe("Its weight"),
});

/** What a task saved, to wait on the same call after a restart rather than paying twice. */
const savedState = z.object({ id: ulidSchema });

/**
 * `rpc.api.renders.generate(...)`, the MCP tool: renders images on Tensor.Art (TAMS) and
 * keeps them in the caller's Gallery. A task for clients that take tasks; others wait up to
 * 200 s, then get the call's id for get_job. The server finishes the call either way.
 */
export default authed.mutation({
    input: z.object({
        prompt: z.string().min(1).max(10_000).describe("What to draw"),
        negative_prompt: z.string().max(10_000).default("").describe("What to keep out"),
        model: z
            .string()
            .regex(/^\d+$/, "A Tensor.Art model id")
            .optional()
            .describe("Tensor.Art checkpoint ID (from the model page URL). Default: the server's checkpoint"),
        seed: z.number().int().default(-1).describe("-1 for random"),
        steps: z.number().int().min(1).max(60).default(30).describe("Sampling steps"),
        cfg_scale: z.number().min(1).max(20).default(7).describe("How closely to follow the prompt"),
        sampler: z.string().max(100).default("Euler a").describe("Sampler name, as Tensor.Art names it"),
        width: z.number().int().min(256).max(2048).default(832).describe("Width in pixels"),
        height: z.number().int().min(256).max(2048).default(1216).describe("Height in pixels"),
        clip_skip: z.number().int().min(1).max(4).default(2).describe("CLIP skip"),
        count: z.number().int().min(1).max(4).default(1).describe("How many images (1 to 4)"),
        loras: z
            .array(weighted)
            .max(10)
            .default([])
            .describe("LoRAs to apply. Add their trigger words to the prompt if they have any"),
        embeddings: z
            .array(weighted)
            .max(10)
            .default([])
            .describe("Textual inversion embeddings, e.g. negative embeddings"),
        upscale: z
            .object({
                upscaler: z.enum(UPSCALERS).default("4x-UltraSharp").describe("The upscaler"),
                scale: z
                    .number()
                    .min(1)
                    .max(4)
                    .default(2)
                    .describe("Output size factor; the result may be at most 8,294,400 pixels"),
                steps: z.number().int().min(1).max(60).default(10).describe("Steps of the second (hires) pass"),
                denoising_strength: z
                    .number()
                    .min(0)
                    .max(1)
                    .default(0.35)
                    .describe("How much the hires pass may change the image"),
            })
            .optional()
            .describe("Add a hires upscale pass. Omit for no upscaling"),
    }),
    handler: async (ctx, input) => {
        const renders = ctx.renders;
        if (!renders) throw new RpcError("INTERNAL", "Image generation is not set up on this server");
        // A task run again after a restart waits on the call it started.
        const saved = savedState.safeParse(ctx.mcp?.state);
        let id = saved.success ? saved.data.id : null;
        if (id === null) {
            id = await renders.start(ctx.user.id, await renderStore.clientHostOf(ctx.db, ctx.sessionId), {
                prompt: input.prompt,
                negativePrompt: input.negative_prompt,
                model: input.model ?? renders.defaultModel,
                seed: input.seed,
                steps: input.steps,
                cfgScale: input.cfg_scale,
                sampler: input.sampler,
                width: input.width,
                height: input.height,
                clipSkip: input.clip_skip,
                count: input.count,
                loras: input.loras,
                embeddings: input.embeddings,
                upscale: input.upscale
                    ? {
                          upscaler: input.upscale.upscaler,
                          scale: input.upscale.scale,
                          steps: input.upscale.steps,
                          denoisingStrength: input.upscale.denoising_strength,
                      }
                    : null,
            });
            await ctx.mcp?.saveState({ id });
        }
        await ctx.mcp?.progress(0, undefined, "Rendering on Tensor.Art");
        const waitMs = ctx.mcp?.taskId ? TASK_WAIT_MS : CALL_WAIT_MS;
        return answerFor(id, await renders.outcome(ctx.user.id, id, waitMs));
    },
    invalidates: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
    tool: {
        ...callTool(
            "Generates images on Tensor.Art (TAMS) and keeps them in the user's Gallery on numsgil.co. Answers with each render's id, address, seed and size, a preview of each, and how to show it in a note (![[render:<id>]] alone on its line, in a space the user owns). Long renders (upscale, several images) may answer with the call's id instead: wait for it with get_job; the server finishes the call either way. A call Tensor.Art refuses or fails is not kept.",
            { destructiveHint: false, idempotentHint: false, openWorldHint: true },
        ),
        task: true,
    },
});
