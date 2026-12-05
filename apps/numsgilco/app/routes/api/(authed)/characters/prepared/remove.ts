import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { characterId, characters, characterTag } from "@/server/rules/characters.ts";
import { ulidSchema } from "@/server/ulid.ts";

/** `rpc.api.characters.prepared.remove({ id, preparedId })`: empties a prepared slot. */
export default authed.mutation({
    input: z.object({ id: characterId, preparedId: ulidSchema }),
    handler: (ctx, input) => characters.unprepare(ctx.db, ctx.user, input.id, input.preparedId),
    invalidates: (input) => [characterTag(input.id)],
});
