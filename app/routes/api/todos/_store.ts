// Private to the API (the leading "_" keeps it out of the procedure tree).
// In-memory for the prototype: lost on restart.
import * as v from "valibot";
import { RpcError } from "@/framework/rpc/errors.ts";

export interface Todo {
    id: number;
    title: string;
    done: boolean;
    createdAt: Date;
}

export const todoId = v.object({ id: v.pipe(v.number(), v.integer()) });

const todos: Todo[] = [];
let nextId = 1;

export const store = {
    list: (): Todo[] => todos,

    add(title: string): Todo {
        const todo: Todo = { id: nextId++, title, done: false, createdAt: new Date() };
        todos.push(todo);
        return todo;
    },

    /** Throws NOT_FOUND, which the client receives as such. */
    get(id: number): Todo {
        const todo = todos.find((candidate) => candidate.id === id);
        if (!todo) {
            throw new RpcError("NOT_FOUND", `No todo ${id}`);
        }
        return todo;
    },

    toggle(id: number): Todo {
        const todo = store.get(id);
        todo.done = !todo.done;
        return todo;
    },
};
