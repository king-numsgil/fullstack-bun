import { authed } from "@/server/procedures.ts";
import { todoChangeTags } from "@/server/policies.ts";
import { store, todoId } from "@/app/routes/api/todos/_store.ts";

/**
 * POST /api/todos/toggle `{"id": 1}`, the MCP tool toggle_todo: the caller's own todos only
 * (any todo for an admin).
 */
export default authed.mutation({
    input: todoId,
    handler: (ctx, input) => store.toggle(ctx.db, ctx.user, input.id),
    invalidates: (_input, todo) => todoChangeTags(todo),
    tool: {
        name: "toggle_todo",
        description: "Marks a todo done, or not done if it was.",
        annotations: { idempotentHint: false },
    },
});
