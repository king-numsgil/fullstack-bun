import * as z from "zod";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/**
 * `rpc.api.notes.setProperties({ noteId, baseVersion, properties })`: the values a note's
 * controls were moved to, saved from its page (owner and editors), as a new version. Only
 * properties its ```controls blocks set; CONFLICT if someone saved since `baseVersion`.
 */
export default authed.mutation({
    input: z.object({
        noteId,
        baseVersion: z.number().int(),
        properties: z
            .array(z.object({ key: z.string().trim().min(1).max(100), value: z.string().max(10_000) }))
            .min(1)
            .max(100),
    }),
    handler: (ctx, input) => notes.setProperties(ctx.db, ctx.user, input.noteId, input.properties, input.baseVersion),
    invalidates: (_input, note) => [spaceTag(note.spaceId)],
});
