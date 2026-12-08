import * as z from "zod";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceId } from "@/server/spaces.ts";

/**
 * `rpc.api.notes.preview({ spaceId, body, noteId?, title?, tags?, properties? })`: the body
 * rendered as it would be saved (owner and editors). `noteId`, the note being edited, is left
 * out of its own queries; the form's title, tags and properties are what they read as `this`
 * (the stored ones when left out).
 */
export default authed.query({
    input: z.object({
        spaceId,
        body: z.string().max(500_000),
        noteId: noteId.nullable().default(null),
        title: z.string().max(200).optional(),
        tags: z.array(z.string().max(60)).max(500).optional(),
        properties: z
            .array(z.object({ key: z.string().max(100), value: z.string().max(10_000) }))
            .max(500)
            .optional(),
    }),
    handler: (ctx, input) =>
        notes.preview(ctx.db, ctx.user, input.spaceId, input.body, {
            id: input.noteId,
            title: input.title,
            tags: input.tags,
            properties: input.properties,
        }),
});
