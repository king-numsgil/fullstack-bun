import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { userSpacesTag } from "@/server/policies.ts";
import { spaceName, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.create({ name })`: a new space, owned by the caller. */
export default authed.mutation({
    input: v.object({ name: spaceName }),
    handler: (ctx, input) => spaces.create(ctx.db, ctx.user, input.name),
    invalidates: (_input, _space, ctx) => [userSpacesTag(ctx.user.id)],
});
