// Private to the API (the leading "_" keeps it out of the procedure tree).
// The todos table, from db/migrations/0001_create_todos.sql. Each function takes the
// database to use: `ctx.db`, or a transaction (`tx`) when the caller opened one.
import type { SQL } from "bun";
import * as v from "valibot";
import { RpcError } from "@/framework/rpc/errors.ts";

export interface Todo {
    id: number;
    title: string;
    done: boolean;
    createdAt: Date;
}

export const todoId = v.object({ id: v.pipe(v.number(), v.integer()) });

export const store = {
    async list(db: SQL): Promise<Todo[]> {
        return await db<Todo[]>`select id, title, done, created_at as "createdAt" from todos order by id`;
    },

    async add(db: SQL, title: string): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            insert into todos (title) values (${title})
            returning id, title, done, created_at as "createdAt"`;
        if (!todo) {
            throw new RpcError("INTERNAL", "The insert returned no row");
        }
        return todo;
    },

    /** Throws NOT_FOUND, which the client receives as such. */
    async get(db: SQL, id: number): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            select id, title, done, created_at as "createdAt" from todos where id = ${id}`;
        if (!todo) {
            throw new RpcError("NOT_FOUND", `No todo ${id}`);
        }
        return todo;
    },

    async toggle(db: SQL, id: number): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            update todos set done = not done where id = ${id}
            returning id, title, done, created_at as "createdAt"`;
        if (!todo) {
            throw new RpcError("NOT_FOUND", `No todo ${id}`);
        }
        return todo;
    },
};
