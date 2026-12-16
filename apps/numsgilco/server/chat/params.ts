// Inference parameters, layered model → project → chat: each level a partial set, a later
// level winning key by key. `extra` is sent as is, merged into the request's body, for what a
// provider has of its own (Z.AI's `thinking`).
import * as z from "zod";
import { REASONING_EFFORTS } from "@/app/chat-params.ts";

/** One level's parameters: what it sets, nothing for what it leaves to the level before. */
export const paramsSchema = z
    .object({
        temperature: z.number().min(0).max(5).optional(),
        top_p: z.number().min(0).max(1).optional(),
        top_k: z.number().int().min(0).max(1000).optional(),
        min_p: z.number().min(0).max(1).optional(),
        max_tokens: z.number().int().min(1).max(10_000_000).optional(),
        frequency_penalty: z.number().min(-2).max(2).optional(),
        presence_penalty: z.number().min(-2).max(2).optional(),
        repetition_penalty: z.number().min(0).max(5).optional(),
        seed: z.number().int().optional(),
        stop: z.array(z.string().min(1).max(100)).max(8).optional(),
        /** How hard a reasoning model thinks; each model takes some of these (GLM-5.3+: low, high, max). */
        reasoning_effort: z.enum(REASONING_EFFORTS).optional(),
        /** Sent as is, beside the rest of the body. */
        extra: z.record(z.string(), z.unknown()).optional(),
    })
    .strict();

export type Params = z.infer<typeof paramsSchema>;

/** Where a merged value came from. */
export type ParamSource = "model" | "project" | "chat";

/** The levels merged, later winning; `extra` merged key by key too. */
export function mergeParams(...levels: (Params | null | undefined)[]): Params {
    const merged: Params = {};
    let extra: Record<string, unknown> | undefined;
    for (const level of levels) {
        if (!level) {
            continue;
        }
        const { extra: levelExtra, ...rest } = level;
        Object.assign(merged, rest);
        if (levelExtra) {
            extra = { ...extra, ...levelExtra };
        }
    }
    return extra ? { ...merged, extra } : merged;
}

/** A stored level, read leniently: what no longer validates is dropped rather than failing a send. */
export function readParams(value: unknown): Params {
    const parsed = paramsSchema.safeParse(value);
    return parsed.success ? parsed.data : {};
}

/** What goes into the request's body: the known keys, then `extra` over them. */
export function bodyParams(params: Params): Record<string, unknown> {
    const { extra, ...known } = params;
    return { ...known, ...extra };
}
