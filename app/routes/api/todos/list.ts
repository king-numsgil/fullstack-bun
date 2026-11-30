import { query } from "@/server/procedures.ts";
import { store } from "./_store.ts";

/** GET /api/todos/list, `rpc.api.todos.list()`. */
export default query({
    tags: ["todos"],
    handler: (ctx) => store.list(ctx.db),
});
