// Compile-time checks for the RPC client types. Each "expect error" directive
// below fails `bun check` if its line stops being a type error. Never executed.
import type { RpcClient } from "../framework/rpc/client.ts";
import type { Todo, procedures } from "../server/api.ts";

declare const rpc: RpcClient<typeof procedures>;

export async function typeChecks() {
    const todos: Todo[] = await rpc.api.listTodos();
    const added: Todo = await rpc.api.addTodo({ title: "milk" });
    const pong: string = await rpc.api.ping();

    // @ts-expect-error: addTodo needs a title
    await rpc.api.addTodo({});
    // @ts-expect-error: title must be a string
    await rpc.api.addTodo({ title: 42 });
    // @ts-expect-error: listTodos takes no input
    await rpc.api.listTodos({ title: "x" });
    // @ts-expect-error: no such procedure
    await rpc.api.removeTodo();
    // @ts-expect-error: the result is Todo[], not string
    const wrong: string = await rpc.api.listTodos();

    return { todos, added, pong, wrong };
}
