import * as v from "valibot";
import { notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId } from "@/server/spaces.ts";

/** `rpc.api.notes.search({ spaceId, text })`: readable notes whose title or body contains the text. */
export default authed.query({
    input: v.object({ spaceId, text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)) }),
    handler: (ctx, input) => notes.search(ctx.db, ctx.user, input.spaceId, input.text),
    tags: (input) => [spaceTag(input.spaceId)],
});
