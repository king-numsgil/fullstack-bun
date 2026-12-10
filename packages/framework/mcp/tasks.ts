// MCP tasks (the 2026-07-28 tasks extension, io.modelcontextprotocol/tasks): a tool call that
// answers at once with a task, which the client polls with tasks/get until it completes.
// The SDK (2.4.0) has no runtime for them, but lets a server return the task body from
// tools/call and serve tasks/get and tasks/cancel as methods of its own (spike, 2026-12-10).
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

interface TaskRecord extends TaskView {
    /** Whose task it is: only the same caller may read or cancel it. */
    owner: string;
    abort: AbortController;
    expiresAt: number;
}

/** What happened to a task, for an app's logs (`createMcpServer`'s `tasks.log`). */
export type TaskEvent =
    | { event: "created"; taskId: string; tool: string }
    | { event: "polled"; taskId: string; status: TaskStatus }
    | { event: "cancelled"; taskId: string }
    | { event: "finished"; taskId: string; status: TaskStatus };

export interface TaskStoreOptions {
    /** How long a task is kept after it was created. Default: an hour. */
    ttlMs?: number;
    /** How often the client is told to poll. Default: 5 s. */
    pollIntervalMs?: number;
}

/**
 * The tasks of one server, in memory: a restart loses them (the spec wants them durable; an
 * app with long jobs keeps those in its database and can always answer from there).
 */
export function createTaskStore(options: TaskStoreOptions = {}) {
    const ttlMs = options.ttlMs ?? 3_600_000;
    const pollIntervalMs = options.pollIntervalMs ?? 5000;
    const tasks = new Map<string, TaskRecord>();

    function sweep(now: number) {
        for (const [id, task] of tasks) {
            if (task.expiresAt <= now) tasks.delete(id);
        }
    }

    function view(task: TaskRecord): TaskView {
        const { owner: _owner, abort: _abort, expiresAt: _expiresAt, ...shown } = task;
        return shown;
    }

    return {
        create(owner: string): { view: TaskView; signal: AbortSignal } {
            const now = Date.now();
            sweep(now);
            const at = new Date(now).toISOString();
            const task: TaskRecord = {
                taskId: crypto.randomUUID(),
                status: "working",
                createdAt: at,
                lastUpdatedAt: at,
                ttlMs,
                pollIntervalMs,
                owner,
                abort: new AbortController(),
                expiresAt: now + ttlMs,
            };
            tasks.set(task.taskId, task);
            return { view: view(task), signal: task.abort.signal };
        },
        /** The caller's task, or undefined (unknown, expired, or someone else's: told apart nowhere). */
        get(owner: string, taskId: string): TaskView | undefined {
            const task = tasks.get(taskId);
            return task && task.owner === owner && task.expiresAt > Date.now() ? view(task) : undefined;
        },
        /** A working task's status message (its progress). */
        update(taskId: string, statusMessage: string): void {
            const task = tasks.get(taskId);
            if (task?.status !== "working") return;
            task.statusMessage = statusMessage;
            task.lastUpdatedAt = new Date().toISOString();
        },
        finish(taskId: string, result: CallToolResult): TaskStatus | undefined {
            const task = tasks.get(taskId);
            if (task?.status !== "working") return task?.status;
            task.status = "completed";
            task.result = result;
            task.lastUpdatedAt = new Date().toISOString();
            return task.status;
        },
        /** Cooperative: the work is told to stop, and the task is cancelled unless it already ended. */
        cancel(owner: string, taskId: string): boolean {
            const task = tasks.get(taskId);
            if (!task || task.owner !== owner) return false;
            if (task.status === "working") {
                task.status = "cancelled";
                task.lastUpdatedAt = new Date().toISOString();
                task.abort.abort(new Error("Cancelled by the client (tasks/cancel)"));
            }
            return true;
        },
    };
}

export type TaskStore = ReturnType<typeof createTaskStore>;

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
