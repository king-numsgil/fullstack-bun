import { authed } from "@/server/procedures.ts";
import { characters, userCharactersTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.list()`: the caller's characters, by name. */
export default authed.query({
    handler: (ctx) => characters.list(ctx.db, ctx.user),
    tags: (_input, _list, ctx) => [userCharactersTag(ctx.user.id)],
});
