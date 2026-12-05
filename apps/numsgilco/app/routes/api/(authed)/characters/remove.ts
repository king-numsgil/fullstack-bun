import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag, userCharactersTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.remove({ id })`: deletes the character and its spellbook. */
export default authed.mutation({
    input: z.object({ id: characterId }),
    handler: (ctx, input) => characters.remove(ctx.db, ctx.user, input.id),
    invalidates: (input, _result, ctx) => [userCharactersTag(ctx.user.id), characterTag(input.id)],
});
