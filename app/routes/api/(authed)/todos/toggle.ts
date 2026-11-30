import { authed } from "@/server/procedures.ts";
import { store, todoId } from "@/app/routes/api/todos/_store.ts";

/** POST /api/todos/toggle `{"id": 1}`: refreshes both the list and that todo. Logged-in users only. */
export default authed.mutation({
    input: todoId,
    invalidates: (input) => ["todos", `todo:${input.id}`],
    handler: (ctx, input) => store.toggle(ctx.db, input.id),
});
