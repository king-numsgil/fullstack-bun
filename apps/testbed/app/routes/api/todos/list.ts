import { query } from "@/server/procedures.ts";
import { todoListTags } from "@/server/policies.ts";
import { store } from "./_store.ts";

/** GET /api/todos/list, the MCP tool list_todos: the caller's todos (every todo for an admin, none for a visitor). */
export default query({
    handler: (ctx) => store.list(ctx.db, ctx.user),
    tags: (_input, _todos, ctx) => todoListTags(ctx.user),
    tool: { name: "list_todos", description: "Lists the user's todos, as JSON." },
});
