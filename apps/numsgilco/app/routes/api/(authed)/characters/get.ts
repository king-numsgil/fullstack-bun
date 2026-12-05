import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";

/** `rpc.api.characters.get({ id })`: one of the caller's characters, with its sources, spells and prepared slots. */
export default authed.query({
    input: z.object({ id: characterId }),
    handler: (ctx, input) => characters.get(ctx.db, ctx.user, input.id),
    tags: (input) => [characterTag(input.id)],
});
