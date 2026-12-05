import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.spells.remove({ id, spellId })`: takes a spell out of the spellbook (or spells known). */
export default authed.mutation({
    input: z.object({ id: characterId, spellId: z.string().min(1).max(100) }),
    handler: (ctx, input) => characters.removeSpell(ctx.db, ctx.user, input.id, input.spellId),
    invalidates: (input) => [characterTag(input.id)],
});
