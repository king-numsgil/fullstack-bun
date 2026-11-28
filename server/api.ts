import * as v from "valibot";
import { RpcError } from "../framework/rpc/errors.ts";
import { createProcedures } from "../framework/rpc/procedure.ts";

export interface AppContext {
    /** Per HTTP request, or per WebSocket connection. Auth will live here. */
    id: string;
}

export function createContext(_request: Request): AppContext {
    return { id: crypto.randomUUID() };
}

export interface Todo {
    id: number;
    title: string;
    done: boolean;
    createdAt: Date;
}

const todoId = v.object({ id: v.pipe(v.number(), v.integer()) });

// In-memory store for the prototype.
const todos: Todo[] = [];
let nextId = 1;

const { query, mutation } = createProcedures<AppContext>();

export const procedures = {
    // GET /api/todos/list
    listTodos: query({
        namespace: "todos",
        name: "list",
        tags: ["todos"],
        handler: () => todos,
    }),

    // POST /api/todos/add  {"title": "..."}
    addTodo: mutation({
        namespace: "todos",
        name: "add",
        input: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
        invalidates: ["todos"],
        handler: (_ctx, input) => {
            const todo: Todo = { id: nextId++, title: input.title, done: false, createdAt: new Date() };
            todos.push(todo);
            return todo;
        },
    }),

    // GET /api/todos/get?input={"id":1}
    getTodo: query({
        namespace: "todos",
        name: "get",
        input: todoId,
        tags: (input) => [`todo:${input.id}`],
        handler: (_ctx, input) => {
            const todo = todos.find((candidate) => candidate.id === input.id);
            if (!todo) {
                throw new RpcError("NOT_FOUND", `No todo ${input.id}`);
            }
            return todo;
        },
    }),

    // POST /api/todos/toggle  {"id": 1}
    toggleTodo: mutation({
        namespace: "todos",
        name: "toggle",
        input: todoId,
        invalidates: (input) => ["todos", `todo:${input.id}`],
        handler: (_ctx, input) => {
            const todo = todos.find((candidate) => candidate.id === input.id);
            if (!todo) {
                throw new RpcError("NOT_FOUND", `No todo ${input.id}`);
            }
            todo.done = !todo.done;
            return todo;
        },
    }),

    // GET /api/ping: no namespace
    ping: query({
        handler: () => "pong",
    }),
};
