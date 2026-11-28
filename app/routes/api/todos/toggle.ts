import { mutation } from "@/server/procedures.ts";
import { store, todoId } from "./_store.ts";

/** POST /api/todos/toggle `{"id": 1}`: refreshes both the list and that todo. */
export default mutation({
    input: todoId,
    invalidates: (input) => ["todos", `todo:${input.id}`],
    handler: (_ctx, input) => store.toggle(input.id),
});
