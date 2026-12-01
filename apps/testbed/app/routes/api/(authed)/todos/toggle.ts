import { authed } from "@/server/procedures.ts";
import { todoChangeTags } from "@/server/policies.ts";
import { store, todoId } from "@/app/routes/api/todos/_store.ts";

/** POST /api/todos/toggle `{"id": 1}`: the caller's own todos only (any todo for an admin). */
export default authed.mutation({
    input: todoId,
    handler: (ctx, input) => store.toggle(ctx.db, ctx.user, input.id),
    invalidates: (_input, todo) => todoChangeTags(todo),
});
