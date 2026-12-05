import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";

/**
 * `rpc.api.characters.granted({ id })`: the spells the character's domains, bloodlines... grant
 * at its level (domains: up to its highest spell slot). Computed, never stored.
 */
export default authed.query({
    input: z.object({ id: characterId }),
    handler: (ctx, input) => characters.granted(ctx.db, ctx.user, input.id),
    tags: (input) => [characterTag(input.id)],
});
