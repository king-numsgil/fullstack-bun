import { authed } from "@/server/procedures.ts";
import { characterFields, characters, characterTag, userCharactersTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.create({ name, classId, level, prepared, slots?, sources? })`: a new character, as its detail. */
export default authed.mutation({
    input: characterFields,
    handler: (ctx, input) => characters.create(ctx.db, ctx.user, input),
    invalidates: (_input, character, ctx) => [userCharactersTag(ctx.user.id), characterTag(character.id)],
});
