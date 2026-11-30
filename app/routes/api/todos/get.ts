import { query } from "@/server/procedures.ts";
import { store, todoId } from "./_store.ts";

/** GET /api/todos/get?input={"id":1}, `rpc.api.todos.get({ id })`. NOT_FOUND for unknown ids. */
export default query({
    input: todoId,
    tags: (input) => [`todo:${input.id}`],
    handler: (ctx, input) => store.get(ctx.db, input.id),
});
