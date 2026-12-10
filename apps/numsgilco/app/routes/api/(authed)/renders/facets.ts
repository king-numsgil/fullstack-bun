import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore } from "@/server/renders/store.ts";

/** `rpc.api.renders.facets()`: the Gallery sidebar's filters, the caller's clients and months. */
export default authed.query({
    handler: (ctx) => renderStore.facets(ctx.db, ctx.user.id),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
});
