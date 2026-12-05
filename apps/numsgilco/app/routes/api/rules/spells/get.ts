import * as z from "zod";
import { query } from "@/server/procedures.ts";
import { spells } from "@/server/rules/spells.ts";

/** `rpc.api.rules.spells.get({ id })`: a spell with every list it is on ("spell:fireball"). Public. */
export default query({
    input: z.object({ id: z.string().min(1).max(100).describe("The spell's id, spell:<name> (spell:fireball)") }),
    handler: (ctx, input) => spells.get(ctx.db, input.id),
});
