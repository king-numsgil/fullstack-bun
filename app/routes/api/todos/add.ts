import * as v from "valibot";
import { mutation } from "@/server/procedures.ts";
import { store } from "./_store.ts";

/** POST /api/todos/add `{"title": "..."}`, `rpc.api.todos.add({ title })`. */
export default mutation({
    input: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
    invalidates: ["todos"],
    handler: (_ctx, input) => store.add(input.title),
});
