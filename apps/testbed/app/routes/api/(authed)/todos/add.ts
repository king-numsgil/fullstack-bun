import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { todoChangeTags } from "@/server/policies.ts";
import { store } from "@/app/routes/api/todos/_store.ts";

/**
 * POST /api/todos/add `{"title": "..."}`, `rpc.api.todos.add({ title })`, the MCP tool
 * add_todo. The caller owns the new todo.
 */
export default authed.mutation({
    input: z.object({ title: z.string().trim().min(1).describe("What there is to do") }),
    handler: (ctx, input) => store.add(ctx.db, ctx.user, input.title),
    invalidates: (_input, todo) => todoChangeTags(todo),
    tool: {
        name: "add_todo",
        description: "Adds a todo to the user's list.",
        text: (todo) => `Added todo ${todo.id}: ${todo.title}`,
    },
});
