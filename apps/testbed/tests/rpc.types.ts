// Compile-time checks for the RPC client types. Each "expect error" directive
// below fails `bun check` if its line stops being a type error. Never executed.
import type { SourceAccessor } from "solid-js";
import type { RpcClient } from "@numsgil/framework/rpc/client.ts";
import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import type { Todo } from "@/app/routes/api/todos/_store.ts";
import type { procedures } from "@/server/api.gen.ts";

declare const rpc: RpcClient<typeof procedures>;

export async function callChecks() {
    const todos: Todo[] = await rpc.api.todos.list();
    const added: Todo = await rpc.api.todos.add({ title: "milk" });
    const pong: string = await rpc.api.ping();

    // @ts-expect-error: todos.add needs a title
    await rpc.api.todos.add({});
    // @ts-expect-error: title must be a string
    await rpc.api.todos.add({ title: 42 });
    // @ts-expect-error: todos.list takes no input
    await rpc.api.todos.list({ title: "x" });
    // @ts-expect-error: no such procedure
    await rpc.api.todos.remove();
    // @ts-expect-error: a namespace is not callable
    await rpc.api.todos();
    // @ts-expect-error: the result is Todo[], not string
    const wrong: string = await rpc.api.todos.list();

    return { todos, added, pong, wrong };
}

export function liveQueryChecks() {
    // Each key narrows to its own procedure (a regression guard: without `const K`
    // in createLiveQuery, every key gave the union of all query outputs).
    const list: SourceAccessor<Todo[]> = createLiveQuery(rpc, "todos.list");
    const one: SourceAccessor<Todo> = createLiveQuery(rpc, "todos.get", () => ({ id: 1 }));
    // @ts-expect-error: mutations cannot be live
    createLiveQuery(rpc, "todos.add");
    // @ts-expect-error: no such query
    createLiveQuery(rpc, "todos.nope");
    // @ts-expect-error: the input must be { id: number }
    createLiveQuery(rpc, "todos.get", () => ({ id: "1" }));
    return { list, one };
}
