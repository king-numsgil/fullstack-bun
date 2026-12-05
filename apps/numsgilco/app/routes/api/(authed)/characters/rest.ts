import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.rest({ id })`: a new day. Every prepared and spontaneous slot is available again. */
export default authed.mutation({
    input: z.object({ id: characterId }),
    handler: (ctx, input) => characters.rest(ctx.db, ctx.user, input.id),
    invalidates: (input) => [characterTag(input.id)],
});
