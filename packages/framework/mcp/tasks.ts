// MCP tasks (the 2026-07-28 tasks extension, io.modelcontextprotocol/tasks): a tool call that
// answers at once with a task, which the client polls with tasks/get until it completes.
// The SDK (2.4.0) has no runtime for them, but lets a server return the task body from
// tools/call and serve tasks/get and tasks/cancel as methods of its own (spike, 2026-12-10).
// Tasks live in the `mcp_tasks` table (framework migration 0004), so a restart loses none.
import type { SQL } from "bun";
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { StandardSchemaV1 } from "../rpc/schema.ts";

export const TASKS_EXTENSION = "io.modelcontextprotocol/tasks";

export type TaskStatus = "working" | "completed" | "cancelled" | "failed";

/** A task as `tasks/get` reports it. */
export interface TaskView {
    taskId: string;
    status: TaskStatus;
    statusMessage?: string;
    createdAt: string;
    lastUpdatedAt: string;
    ttlMs: number;
    pollIntervalMs: number;
    /** What the call would have answered: once `completed`. */
    result?: CallToolResult;
}

/** A task to run again in this process (`claimLeftovers`). */
export interface LeftoverTask {
    taskId: string;
    tool: string;
    owner: string;
    input: unknown;
    state: unknown;
}

/** What happened to a task, for an app's logs (`createMcpServer`'s `tasks.log`). */
export type TaskEvent =
    | { event: "created"; taskId: string; tool: string }
    | { event: "polled"; taskId: string; status: TaskStatus }
    | { event: "cancelled"; taskId: string }
    | { event: "resumed"; taskId: string; tool: string }
    | { event: "finished"; taskId: string; status: TaskStatus };

export interface TaskStoreOptions {
    /** How long a task is kept after it was created. Default: a day. */
    ttlMs?: number;
    /** How often the client is told to poll. Default: 5 s. */
    pollIntervalMs?: number;
}

interface TaskRow {
    id: string;
    status: TaskStatus;
    statusMessage: string | null;
    result: CallToolResult | null;
    ttlMs: number;
    pollIntervalMs: number;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * This process's name among the task runners: what a task records as its `runner`, so the
 * next process knows which ones were left working. Kept on globalThis so a hot reload (dev),
 * whose old code is still running its tasks, does not take them over.
 */
export function processRunner(): string {
    const holder = globalThis as { __numsgilTaskRunner?: string };
    holder.__numsgilTaskRunner ??= crypto.randomUUID();
    return holder.__numsgilTaskRunner;
}

/**
 * A value as JSON text, for a `::text::jsonb` cast. Bun types a parameter by its cast: with
 * `::jsonb` alone it encodes the JSON text again (stored as a string); an object passed as is
 * would do, but not a bare string.
 */
function json(value: unknown): string {
    return JSON.stringify(value);
}

function viewOf(row: TaskRow): TaskView {
    return {
        taskId: row.id,
        status: row.status,
        ...(row.statusMessage === null ? {} : { statusMessage: row.statusMessage }),
        createdAt: row.createdAt.toISOString(),
        lastUpdatedAt: row.updatedAt.toISOString(),
        ttlMs: row.ttlMs,
        pollIntervalMs: row.pollIntervalMs,
        ...(row.status === "completed" && row.result !== null ? { result: row.result } : {}),
    };
}

const COLUMNS = (db: SQL) => db`
    id, status, status_message as "statusMessage", result, ttl_ms as "ttlMs",
    poll_interval_ms as "pollIntervalMs", created_at as "createdAt", updated_at as "updatedAt"`;

/** The tasks of a server, in the database, run by `runner` (default: this process). */
export function createTaskStore(db: SQL, options: TaskStoreOptions & { runner?: string } = {}) {
    const ttlMs = options.ttlMs ?? 86_400_000;
    const pollIntervalMs = options.pollIntervalMs ?? 5000;
    const runner = options.runner ?? processRunner();

    return {
        runner,
        /** Recorded before the client hears of it (the spec: "durably created"). */
        async create(owner: string, tool: string, input: unknown): Promise<TaskView> {
            const [row] = await db<TaskRow[]>`
                insert into mcp_tasks (id, tool, owner, input, runner, ttl_ms, poll_interval_ms, expires_at)
                values (${crypto.randomUUID()}, ${tool}, ${owner}, ${json(input ?? {})}::text::jsonb, ${runner}, ${ttlMs},
                    ${pollIntervalMs}, now() + make_interval(secs => ${ttlMs / 1000}))
                returning ${COLUMNS(db)}`;
            if (!row) throw new Error("mcp: the task was not recorded");
            return viewOf(row);
        },
        /** The caller's task, or undefined (unknown, expired, or someone else's: told apart nowhere). */
        async get(owner: string, taskId: string): Promise<TaskView | undefined> {
            const [row] = await db<TaskRow[]>`
                select ${COLUMNS(db)} from mcp_tasks
                where id = ${taskId} and owner = ${owner} and expires_at > now()`;
            return row ? viewOf(row) : undefined;
        },
        /** A working task's status message (its progress). */
        async update(taskId: string, statusMessage: string): Promise<void> {
            await db`
                update mcp_tasks set status_message = ${statusMessage}, updated_at = now()
                where id = ${taskId} and status = 'working'`;
        },
        /** The handler's state, for picking the work up again after a restart. */
        async saveState(taskId: string, state: unknown): Promise<void> {
            await db`update mcp_tasks set state = ${json(state ?? null)}::text::jsonb, updated_at = now() where id = ${taskId}`;
        },
        /** Ends a working task; resolves with its status after (unchanged if it had already ended). */
        async finish(
            taskId: string,
            outcome: { result: CallToolResult } | { failed: string },
        ): Promise<TaskStatus | undefined> {
            const [row] =
                "result" in outcome
                    ? await db<{ status: TaskStatus }[]>`
                        update mcp_tasks set status = 'completed', result = ${json(outcome.result)}::text::jsonb, updated_at = now()
                        where id = ${taskId} and status = 'working' returning status`
                    : await db<{ status: TaskStatus }[]>`
                        update mcp_tasks set status = 'failed', status_message = ${outcome.failed}, updated_at = now()
                        where id = ${taskId} and status = 'working' returning status`;
            if (row) return row.status;
            const [now] = await db<{ status: TaskStatus }[]>`select status from mcp_tasks where id = ${taskId}`;
            return now?.status;
        },
        /** Marks the caller's task cancelled if it was working; false when it is not theirs. */
        async cancel(owner: string, taskId: string): Promise<boolean> {
            const [row] = await db<{ id: string }[]>`
                select id from mcp_tasks where id = ${taskId} and owner = ${owner} and expires_at > now()`;
            if (!row) return false;
            await db`
                update mcp_tasks set status = 'cancelled', updated_at = now()
                where id = ${taskId} and status = 'working'`;
            return true;
        },
        /** Takes over the tasks other processes left working (a restart), for this one to run. */
        async claimLeftovers(): Promise<LeftoverTask[]> {
            return db<LeftoverTask[]>`
                update mcp_tasks set runner = ${runner}, updated_at = now()
                where status = 'working' and runner <> ${runner} and expires_at > now()
                returning id as "taskId", tool, owner, input, state`;
        },
    };
}

export type TaskStore = ReturnType<typeof createTaskStore>;

/** Deletes the tasks past their time to live; resolves with how many. Run it daily, like expired sessions. */
export async function deleteExpiredTasks(db: SQL): Promise<number> {
    const rows = await db<{ id: string }[]>`delete from mcp_tasks where expires_at < now() returning id`;
    return rows.length;
}

/** `{ taskId }`, the params of tasks/get and tasks/cancel, as a Standard Schema for the SDK. */
export const taskIdParams: StandardSchemaV1<{ taskId: string }, { taskId: string }> = {
    "~standard": {
        version: 1,
        vendor: "numsgil",
        validate(value) {
            if (typeof value === "object" && value !== null && "taskId" in value && typeof value.taskId === "string") {
                return { value: { taskId: value.taskId } };
            }
            return { issues: [{ message: "taskId (a string) is required" }] };
        },
    },
};

/** Whether the request's envelope declares the tasks extension among the client's capabilities. */
export function declaresTasks(envelope: unknown): boolean {
    if (typeof envelope !== "object" || envelope === null) return false;
    const capabilities = (envelope as Record<string, unknown>)["io.modelcontextprotocol/clientCapabilities"];
    if (typeof capabilities !== "object" || capabilities === null || !("extensions" in capabilities)) return false;
    const extensions = capabilities.extensions;
    return typeof extensions === "object" && extensions !== null && TASKS_EXTENSION in extensions;
}
