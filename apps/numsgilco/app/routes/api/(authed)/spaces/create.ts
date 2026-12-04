import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { userSpacesTag } from "@/server/policies.ts";
import { spaceName, spaces } from "@/server/spaces.ts";
import { addStarterNotes } from "@/server/starter/index.ts";

/**
 * `rpc.api.spaces.create({ name, starter })`: a new space, owned by the caller. With
 * `starter`, it begins with a guide and a kitchen-sink note (the home page's checkbox,
 * on by default there); without, it is empty.
 */
export default authed.mutation({
    input: z.object({ name: spaceName, starter: z.boolean().default(false) }),
    handler: async (ctx, input) => {
        const space = await spaces.create(ctx.db, ctx.user, input.name);
        if (input.starter) {
            await addStarterNotes(ctx.db, ctx.user, space.id);
        }
        return space;
    },
    invalidates: (_input, _space, ctx) => [userSpacesTag(ctx.user.id)],
});
