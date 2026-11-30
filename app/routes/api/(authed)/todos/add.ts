import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { store } from "@/app/routes/api/todos/_store.ts";

/** POST /api/todos/add `{"title": "..."}`, `rpc.api.todos.add({ title })`. Logged-in users only. */
export default authed.mutation({
    input: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
    invalidates: ["todos"],
    handler: (ctx, input) => store.add(ctx.db, input.title),
});
