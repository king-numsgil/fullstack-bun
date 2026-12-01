// Private to the API (the leading "_" keeps it out of the procedure tree).
// The todos table, from db/migrations/. Each function takes the database to use
// (`ctx.db`, or a transaction `tx` when the caller opened one) and who is asking: what
// they may touch comes from server/policies.ts, inside the query itself.
import type { SQL } from "bun";
import * as v from "valibot";
import type { SessionUser } from "@numsgil/framework/auth/sessions.ts";
import { RpcError } from "@numsgil/framework/rpc/errors.ts";
import { todosVisibleTo } from "@/server/policies.ts";

export interface Todo {
    id: number;
    title: string;
    done: boolean;
    createdAt: Date;
    /** Null for todos made before owners existed. */
    ownerId: number | null;
}

export const todoId = v.object({ id: v.pipe(v.number(), v.integer()) });

/** Someone else's todo looks exactly like one that does not exist. */
const notFound = (id: number) => new RpcError("NOT_FOUND", `No todo ${id}`);

export const store = {
    async list(db: SQL, viewer: SessionUser | null): Promise<Todo[]> {
        return await db<Todo[]>`
            select id, title, done, created_at as "createdAt", owner_id as "ownerId"
            from todos where ${todosVisibleTo(db, viewer)} order by id`;
    },

    async add(db: SQL, owner: SessionUser, title: string): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            insert into todos (title, owner_id) values (${title}, ${owner.id})
            returning id, title, done, created_at as "createdAt", owner_id as "ownerId"`;
        if (!todo) {
            throw new RpcError("INTERNAL", "The insert returned no row");
        }
        return todo;
    },

    /** Throws NOT_FOUND, which the client receives as such. */
    async get(db: SQL, viewer: SessionUser | null, id: number): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            select id, title, done, created_at as "createdAt", owner_id as "ownerId"
            from todos where id = ${id} and ${todosVisibleTo(db, viewer)}`;
        if (!todo) {
            throw notFound(id);
        }
        return todo;
    },

    async toggle(db: SQL, viewer: SessionUser, id: number): Promise<Todo> {
        const [todo] = await db<Todo[]>`
            update todos set done = not done
            where id = ${id} and ${todosVisibleTo(db, viewer)}
            returning id, title, done, created_at as "createdAt", owner_id as "ownerId"`;
        if (!todo) {
            throw notFound(id);
        }
        return todo;
    },
};
