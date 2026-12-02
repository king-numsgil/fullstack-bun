import * as v from "valibot";
import { noteFields, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId } from "@/server/spaces.ts";

/** `rpc.api.notes.create({ spaceId, fields })`: owner and editors. A title taken in the space is a CONFLICT. */
export default authed.mutation({
    input: v.object({ spaceId, fields: noteFields }),
    handler: (ctx, input) => notes.create(ctx.db, ctx.user, input.spaceId, input.fields),
    invalidates: (input) => [spaceTag(input.spaceId)],
});
