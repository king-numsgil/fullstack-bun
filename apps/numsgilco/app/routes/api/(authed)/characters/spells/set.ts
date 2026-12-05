import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag, spellLevel } from "@/server/rules/characters.ts";

/**
 * `rpc.api.characters.spells.set({ id, spellId, level })`: adds a spell to the spellbook (or spells
 * known) at the level the character casts it, or changes that level.
 */
export default authed.mutation({
    input: z.object({ id: characterId, spellId: z.string().min(1).max(100), level: spellLevel }),
    handler: (ctx, input) => characters.setSpell(ctx.db, ctx.user, input.id, input.spellId, input.level),
    invalidates: (input) => [characterTag(input.id)],
});
