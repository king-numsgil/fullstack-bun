import { authed } from "@/server/procedures.ts";
import {
    characterChanges,
    characterId,
    characters,
    characterTag,
    userCharactersTag,
} from "@/server/rules/characters.ts";

/**
 * `rpc.api.characters.update({ id, ...changes })`: changes the given fields (name, class, level,
 * slots, slots used today...); `sources`, when given, replaces the whole list. Returns the detail.
 */
export default authed.mutation({
    input: characterChanges.extend({ id: characterId }),
    handler: (ctx, { id, ...changes }) => characters.update(ctx.db, ctx.user, id, changes),
    invalidates: (input, _character, ctx) => [userCharactersTag(ctx.user.id), characterTag(input.id)],
});
