import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";
import { ulidSchema } from "@/server/ulid.ts";

/** `rpc.api.characters.prepared.cast({ id, preparedId, cast })`: marks a prepared slot cast, or not. */
export default authed.mutation({
    input: z.object({ id: characterId, preparedId: ulidSchema, cast: z.boolean() }),
    handler: (ctx, input) => characters.cast(ctx.db, ctx.user, input.id, input.preparedId, input.cast),
    invalidates: (input) => [characterTag(input.id)],
});
