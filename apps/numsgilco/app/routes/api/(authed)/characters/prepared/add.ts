import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag, spellLevel } from "@/server/rules/characters.ts";

/** `rpc.api.characters.prepared.add({ id, spellId, level })`: prepares a spell in one slot of that level. */
export default authed.mutation({
    input: z.object({ id: characterId, spellId: z.string().min(1).max(100), level: spellLevel }),
    handler: (ctx, input) => characters.prepare(ctx.db, ctx.user, input.id, input.spellId, input.level),
    invalidates: (input) => [characterTag(input.id)],
});
