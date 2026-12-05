import * as z from "zod";
import { query } from "@/server/procedures.ts";
import { feats } from "@/server/rules/feats.ts";

/** `rpc.api.rules.feats.get({ id })`: a feat with what it requires and what requires it ("feat:power-attack"). Public. */
export default query({
    input: z.object({ id: z.string().min(1).max(100).describe("The feat's id, feat:<name> (feat:power-attack)") }),
    handler: (ctx, input) => feats.get(ctx.db, input.id),
});
