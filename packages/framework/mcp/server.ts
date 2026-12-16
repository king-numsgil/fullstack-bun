// Serves the procedures marked `tool` as an MCP server (Streamable HTTP), behind OAuth. Each
// tool call runs the procedure as the RPC server would: middleware, validation, handler, and
// a mutation's invalidations, so open pages see what a model changed.
import {
    createMcpHandler,
    ProtocolError,
    ProtocolErrorCode,
    Server,
    type CallToolResult,
    type Tool,
} from "@modelcontextprotocol/server";
import { runProcedure } from "../rpc/core.ts";
import { RpcError, toPayload, type RpcErrorPayload } from "../rpc/errors.ts";
import {
    flattenProcedures,
    type AnyProcedure,
    type CallInfo,
    type ProcedureTree,
    type ProcedureTreeFor,
    type ToolContent,
    type ToolOption,
} from "../rpc/procedure.ts";
import type { StandardSchemaV1 } from "../rpc/schema.ts";
import {
    createTaskStore,
    declaresTasks,
    TASKS_EXTENSION,
    taskIdParams,
    type TaskEvent,
    type TaskStoreOptions,
} from "./tasks.ts";
import type { SQL } from "bun";

export interface McpServerOptions<R extends ProcedureTree, Ctx, Session> {
    /** The server's name and version, as clients show them. */
    name: string;
    version: string;
    /** What the model is told about the server as a whole, when it connects. */
    instructions?: string;
    /** The procedure tree, as for `createRpcServer`: those with a `tool` become tools. */
    procedures: R & ProcedureTreeFor<Ctx>;
    /** The caller, from the request: `createOAuthServer`'s `authenticate`. Its 401 is answered as is. */
    authenticate: (request: Request) => Promise<{ session: Session } | { response: Response }>;
    /**
     * The procedures' context for that caller (`ctx.user` from the grant's user), built for
     * each tool call. `call` is what the call brings beyond its arguments: put it in the
     * context for a handler that reports progress or watches for cancellation. `request` is
     * null for a task resumed after a restart (no request brought it).
     */
    context: (session: Session, request: Request | null, call: McpCall) => Ctx | Promise<Ctx>;
    /** Announces a mutation's tags: the RPC server's `invalidate`, so live queries refetch. */
    invalidate?: (tags: readonly string[]) => void;
    /** The endpoint's path; the OAuth server's `resourcePath`. Default "/mcp". */
    path?: string;
    /** Send unexpected error messages to the model. Default: not in production. */
    exposeInternalErrors?: boolean;
    /**
     * Turns on MCP tasks for the tools marked `tool.task`: advertised in `server/discover`,
     * served by `tasks/get` and `tasks/cancel`, kept in `db`'s `mcp_tasks` table.
     */
    tasks?: McpTasksOptions<Session>;
}

export interface McpTasksOptions<Session> extends TaskStoreOptions {
    /** Where tasks are kept (the framework's `mcp_tasks` table). */
    db: SQL;
    /** Whose a task is (a session id): only that caller may read or cancel it. */
    owner: (session: Session) => string;
    /**
     * The caller back from `owner`, for running a task again after a restart
     * (`resumeTasks`): `createOAuthServer`'s `restoreSession`. Null (the grant ended) fails the
     * task. Without it, tasks left working by a restart fail.
     */
    restore?: (owner: string) => Promise<Session | null>;
    /** Hears each task's events, for logs. */
    log?: (event: TaskEvent) => void;
    /** This process's name among task runners. Default: one per process (`processRunner`); tests set it. */
    runner?: string;
}

/** One tool call, as `createMcpServer`'s `context` gets it. */
export interface McpCall {
    /** The tool's name. */
    tool: string;
    /**
     * Tells the client how far along the call is (`notifications/progress`), when it asked
     * for progress (a progress token in the request); does nothing otherwise.
     */
    progress(progress: number, total?: number, message?: string): Promise<void>;
    /**
     * Whether `progress()` reaches the client: it asked for progress (a progress token), or
     * the call runs as a task, whose status message then says how far along it is.
     */
    progressRequested: boolean;
    /**
     * Aborted when the client cancels the call, or closes the connection it came on. For a
     * task, only `tasks/cancel` aborts it: the request that started it is long answered.
     */
    signal: AbortSignal;
    /** Set when the call runs as a task. */
    taskId?: string;
    /**
     * A task run again after a restart: what its handler saved (`saveState`) before; null
     * otherwise. A handler that finds its earlier state picks the work up from there.
     */
    state: unknown;
    /**
     * Keeps `state` for this task, should it be run again after a restart (a job's id, say):
     * save it as soon as the work has something to resume from. Does nothing outside a task.
     */
    saveState(state: unknown): Promise<void>;
    /**
     * What the client said about itself, as received, for logs and diagnosis: the request's
     * `_meta` envelope (protocol 2026-07-28: its info, protocol version and capabilities).
     */
    client: unknown;
}

/** A tool and the procedure it runs. */
interface Entry {
    key: string;
    procedure: AnyProcedure;
    tool: Tool;
    /** The answer's blocks, from `tool.content`, else one text block from `tool.text`. */
    content: (output: unknown) => ToolContent[];
    /** Runs as a task for clients that support them (`tool.task`). */
    task: boolean;
    /** A task of it may run again after a restart (not `tool.task: { resume: false }`). */
    resumable: boolean;
}

/** MCP's rule for tool names. Procedure names are already narrower; a `tool.name` may not be. */
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;

/** The `authInfo.extra` key that carries a request's caller to the server factory. */
const CALLER = "numsgil/caller";

/**
 * Serves an app's procedures to MCP clients (Claude): every procedure defined with a `tool`
 * option is listed as a tool, and calling it runs the procedure as the user who signed the
 * client in, with the same middleware, validation and rules as the browser's calls.
 *
 * Returns `routes` to spread into `Bun.serve`'s (one route, `/mcp`), and `tools`, the list
 * clients get. Served through the SDK's `createMcpHandler`: protocol 2026-07-28, which
 * Claude speaks, and the 2025 one (`initialize`) for older clients. Stateless: each request
 * is answered on its own, with no MCP session.
 *
 * What the model sees:
 * - each tool's input schema is the procedure's own, as JSON Schema (its library must
 *   implement Standard JSON Schema: zod 4.2 or later does), with each field's `.describe()`;
 * - a result is text (`tool.text`, else a string as it is or JSON), or the blocks
 *   `tool.content` gives (text and images);
 * - a refusal or a failure (an RpcError: NOT_FOUND, FORBIDDEN, invalid input...) is a tool
 *   error carrying its message, which the model reads and can act on. Other errors are
 *   "Internal error" in production, and logged.
 *
 * A wrong tool setup (a duplicate name, an input that is not an object or cannot become
 * JSON Schema) throws here, when the server starts.
 *
 * @example
 * const oauth = createOAuthServer({ db });
 * const mcp = createMcpServer({
 *     name: "todos", version: "1.0.0", procedures,
 *     authenticate: oauth.authenticate,
 *     context: (session) => ({ db, user: session.user }),
 *     invalidate: rpc.invalidate,
 * });
 * Bun.serve({ routes: { ...rpc.routes, ...oauth.routes, ...mcp.routes } });
 */
export function createMcpServer<R extends ProcedureTree, Ctx, Session>(options: McpServerOptions<R, Ctx, Session>) {
    const path = options.path ?? "/mcp";
    const exposeInternal = options.exposeInternalErrors ?? process.env.NODE_ENV !== "production";
    const entries = toolEntries(options.procedures);
    const byName = new Map(entries.map((entry) => [entry.tool.name, entry]));
    const tools = entries.map((entry) => entry.tool);
    const taskOptions = options.tasks;
    const taskStore = taskOptions ? createTaskStore(taskOptions.db, taskOptions) : undefined;
    /** The tasks this process is running, to stop on `tasks/cancel`. */
    const running = new Map<string, AbortController>();

    /**
     * Runs a tool's procedure as the caller: its answer for the model, or the error as a tool
     * error (the model reads it and can act on it).
     */
    async function runTool(
        entry: Entry,
        session: Session,
        request: Request | null,
        call: McpCall,
        args: unknown,
    ): Promise<CallToolResult> {
        const info: CallInfo = { key: entry.key, kind: entry.procedure.kind, transport: "mcp" };
        try {
            const context = await options.context(session, request, call);
            const result = await runProcedure(entry.procedure, context, args, info);
            if (entry.procedure.kind === "mutation") {
                options.invalidate?.(result.tags);
            }
            return { content: entry.content(result.data) };
        } catch (error) {
            if (!(error instanceof RpcError)) {
                console.error(`MCP tool ${entry.tool.name} failed:`, error);
            }
            const payload = toPayload(error, exposeInternal);
            return { content: [{ type: "text", text: errorText(payload) }], isError: true };
        }
    }

    /**
     * Runs a task's procedure in the background (a new task, or one left by a restart, with
     * the state its handler saved), then records how it ended. Never rejects.
     */
    function runTask(
        entry: Entry,
        session: Session,
        request: Request | null,
        task: { taskId: string; args: unknown; state: unknown; client: unknown },
    ): void {
        if (!taskStore || !taskOptions) return;
        const store = taskStore;
        const abort = new AbortController();
        running.set(task.taskId, abort);
        const call: McpCall = {
            tool: entry.tool.name,
            async progress(progress, total, message) {
                await store.update(
                    task.taskId,
                    message ?? (total === undefined ? `${progress}` : `${progress} of ${total}`),
                );
            },
            progressRequested: true,
            signal: abort.signal,
            client: task.client,
            taskId: task.taskId,
            state: task.state,
            saveState: (state) => store.saveState(task.taskId, state),
        };
        void runTool(entry, session, request, call, task.args)
            .then((result) => store.finish(task.taskId, { result }))
            .catch((error: unknown) => {
                console.error(`MCP task ${task.taskId} (${entry.tool.name}) could not be recorded:`, error);
                return store.finish(task.taskId, { failed: "The task could not be recorded" }).catch(() => undefined);
            })
            .then((status) => {
                running.delete(task.taskId);
                if (status) taskOptions.log?.({ event: "finished", taskId: task.taskId, status });
            });
    }

    /**
     * Picks up the tasks a previous process left working (a restart, a deploy): each runs again
     * as its owner (`tasks.restore`), with the state its handler saved. A task whose tool is
     * gone or not resumable, whose owner cannot be restored, or with no `restore`, fails.
     * Call it once the server is up; resolves with how many it took over.
     */
    async function resumeTasks(): Promise<number> {
        if (!taskStore || !taskOptions) return 0;
        const leftovers = await taskStore.claimLeftovers();
        for (const task of leftovers) {
            const entry = byName.get(task.tool);
            const session = entry?.resumable && taskOptions.restore ? await taskOptions.restore(task.owner) : null;
            if (!entry || session === null) {
                const why = !entry
                    ? "Its tool is gone"
                    : !entry.resumable
                      ? "The server restarted, and this tool cannot run twice"
                      : "The server restarted, and the access it ran with has ended";
                const status = await taskStore.finish(task.taskId, { failed: why });
                if (status) taskOptions.log?.({ event: "finished", taskId: task.taskId, status });
                continue;
            }
            taskOptions.log?.({ event: "resumed", taskId: task.taskId, tool: task.tool });
            runTask(entry, session, null, { taskId: task.taskId, args: task.input, state: task.state, client: null });
        }
        return leftovers.length;
    }

    /** One MCP server per request: it knows the caller, and builds their context for each call. */
    function serverFor(session: Session, request: Request): Server {
        const server = new Server(
            { name: options.name, version: options.version },
            {
                capabilities: taskStore ? { tools: {}, extensions: { [TASKS_EXTENSION]: {} } } : { tools: {} },
                instructions: options.instructions,
            },
        );
        server.setRequestHandler("tools/list", () => ({ tools }));
        server.setRequestHandler("tools/call", async (call, served) => {
            const entry = byName.get(call.params.name);
            if (!entry) {
                throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${call.params.name}`);
            }
            const args = call.params.arguments ?? {};
            const client = served.mcpReq.envelope ?? null;

            // A task, for a client that declared it can take one (never to one that did not).
            if (taskStore && taskOptions && entry.task && declaresTasks(client)) {
                const view = await taskStore.create(taskOptions.owner(session), entry.tool.name, args);
                taskOptions.log?.({ event: "created", taskId: view.taskId, tool: entry.tool.name });
                runTask(entry, session, request, { taskId: view.taskId, args, state: null, client });
                // The flat CreateTaskResult; the SDK passes a tools/call `resultType` through.
                return { resultType: "task", ...view } as unknown as CallToolResult;
            }

            const token = served.mcpReq._meta?.progressToken;
            const mcpCall: McpCall = {
                tool: entry.tool.name,
                async progress(progress, total, message) {
                    if (token === undefined) return;
                    await served.mcpReq.notify({
                        method: "notifications/progress",
                        params: {
                            progressToken: token,
                            progress,
                            ...(total === undefined ? {} : { total }),
                            ...(message === undefined ? {} : { message }),
                        },
                    });
                },
                // A cancel from the client, or its connection closing (it gave up waiting).
                progressRequested: token !== undefined,
                signal: AbortSignal.any([served.mcpReq.signal, request.signal]),
                client,
                state: null,
                saveState: async () => {},
            };
            return runTool(entry, session, request, mcpCall, args);
        });

        if (taskStore && taskOptions) {
            const owner = taskOptions.owner(session);
            // Someone else's task is as unknown as a missing one.
            server.setRequestHandler("tasks/get", { params: taskIdParams }, async (params) => {
                const task = await taskStore.get(owner, params.taskId);
                if (!task) {
                    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `No task ${params.taskId}`);
                }
                taskOptions.log?.({ event: "polled", taskId: task.taskId, status: task.status });
                return { ...task };
            });
            server.setRequestHandler("tasks/cancel", { params: taskIdParams }, async (params) => {
                if (!(await taskStore.cancel(owner, params.taskId))) {
                    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `No task ${params.taskId}`);
                }
                // Cooperative: the work here is told to stop; another process's is not (one runner).
                running.get(params.taskId)?.abort(new Error("Cancelled by the client (tasks/cancel)"));
                taskOptions.log?.({ event: "cancelled", taskId: params.taskId });
                return {};
            });
        }
        return server;
    }

    // The callers of the requests being served, by an id the SDK hands the factory back
    // (in `authInfo.extra`, which it passes through untouched).
    const callers = new Map<string, { session: Session; request: Request }>();

    // The SDK's serving entry: protocol 2026-07-28 (server/discover, a `_meta` envelope on
    // every request, which Claude speaks), and a stateless fallback for 2025-era clients
    // (`initialize`). One fresh server per request either way.
    const handler = createMcpHandler((served) => {
        const id = served.authInfo?.extra?.[CALLER];
        const caller = typeof id === "string" ? callers.get(id) : undefined;
        if (!caller) {
            throw new Error("mcp: a request reached the MCP handler without passing authenticate()");
        }
        return serverFor(caller.session, caller.request);
    });

    async function handle(request: Request, server: Bun.Server<unknown>): Promise<Response> {
        // Bun closes a connection after 10 s without data, a streamed answer's quiet spells
        // included: a long tool call sending progress now and then would be cut between two.
        // How long a call may last is the client's to decide.
        server.timeout(request, 0);
        const auth = await options.authenticate(request);
        if ("response" in auth) {
            return auth.response;
        }
        const id = crypto.randomUUID();
        callers.set(id, { session: auth.session, request });
        try {
            const authInfo = { token: "", clientId: "", scopes: [], extra: { [CALLER]: id } };
            return await handler.fetch(request, { authInfo });
        } finally {
            callers.delete(id);
        }
    }

    return { routes: { [path]: handle }, tools, resumeTasks };
}

export interface ToolRunnerOptions<R extends ProcedureTree, Ctx> {
    /** The procedure tree, as for `createRpcServer`: those with a `tool` are the tools. */
    procedures: R & ProcedureTreeFor<Ctx>;
    /** Announces a mutation's tags: the RPC server's `invalidate`, so live queries refetch. */
    invalidate?: (tags: readonly string[]) => void;
    /** Give the model unexpected error messages. Default: not in production. */
    exposeInternalErrors?: boolean;
}

/** A tool call's answer, as `createToolRunner`'s `call` gives it. */
export interface ToolAnswer {
    /** The blocks the MCP server would answer with (`tool.content`, else `tool.text`). */
    content: ToolContent[];
    /** A refusal or a failure: `content` is its message, for the model to read. */
    isError: boolean;
    /** The procedure's own result, before `tool.content` or `tool.text` (undefined on failure). */
    data: unknown;
}

/**
 * The same tools `createMcpServer` serves, for the app's own code to call: for a model the
 * server talks to itself (a chat with tools), rather than one connecting over MCP. `tools`
 * lists them (name, description, input as JSON Schema, annotations); `call(name, ctx, args)`
 * runs one with the context you give it, through the same middleware, validation and
 * handler as every transport (`transport: "tool"`), then announces a mutation's tags.
 * Failures come back as `isError` answers, as over MCP; an unknown name is one too.
 *
 * @example
 * const runner = createToolRunner({ procedures, invalidate: rpc.invalidate });
 * const answer = await runner.call("read_file", ctx, { path: "/Notes/Start.md" });
 */
export function createToolRunner<R extends ProcedureTree, Ctx>(options: ToolRunnerOptions<R, Ctx>) {
    const exposeInternal = options.exposeInternalErrors ?? process.env.NODE_ENV !== "production";
    const entries = toolEntries(options.procedures);
    const byName = new Map(entries.map((entry) => [entry.tool.name, entry]));
    return {
        tools: entries.map((entry) => entry.tool),
        async call(name: string, ctx: Ctx, args: unknown): Promise<ToolAnswer> {
            const entry = byName.get(name);
            if (!entry) {
                return { content: [{ type: "text", text: `No tool named "${name}"` }], isError: true, data: undefined };
            }
            const info: CallInfo = { key: entry.key, kind: entry.procedure.kind, transport: "tool" };
            try {
                const result = await runProcedure(entry.procedure, ctx, args, info);
                if (entry.procedure.kind === "mutation") {
                    options.invalidate?.(result.tags);
                }
                return { content: entry.content(result.data), isError: false, data: result.data };
            } catch (error) {
                if (!(error instanceof RpcError)) {
                    console.error(`Tool ${name} failed:`, error);
                }
                return {
                    content: [{ type: "text", text: errorText(toPayload(error, exposeInternal)) }],
                    isError: true,
                    data: undefined,
                };
            }
        },
    };
}

/** The tools of a procedure tree, checked: names unique and valid, inputs objects with a JSON Schema. */
function toolEntries(tree: ProcedureTree): Entry[] {
    const entries: Entry[] = [];
    const names = new Map<string, string>();
    for (const { key, path, procedure } of flattenProcedures(tree)) {
        const option = procedure.tool as ToolOption<unknown> | undefined;
        if (!option) {
            continue;
        }
        const name = option.name ?? path.at(-1) ?? key;
        if (!TOOL_NAME.test(name)) {
            throw new Error(
                `mcp: "${name}" (${key}) is not a valid tool name (letters, digits, _ - and ., at most 128)`,
            );
        }
        const taken = names.get(name);
        if (taken !== undefined) {
            throw new Error(`mcp: ${taken} and ${key} are both the tool "${name}": give one a tool.name`);
        }
        names.set(name, key);
        if (option.text && option.content) {
            throw new Error(`mcp: ${key} gives both tool.text and tool.content: keep one`);
        }
        const text = option.text ?? defaultText;
        entries.push({
            key,
            procedure,
            tool: {
                name,
                ...(option.title === undefined ? {} : { title: option.title }),
                description: option.description,
                inputSchema: inputSchemaOf(key, procedure.input),
                annotations: {
                    readOnlyHint: procedure.kind === "query",
                    openWorldHint: false,
                    ...option.annotations,
                },
            },
            content: option.content ?? ((output) => [{ type: "text", text: text(output) }]),
            task: option.task !== undefined && option.task !== false,
            resumable: option.task === true,
        });
    }
    return entries;
}

/** The input's JSON Schema, through Standard JSON Schema; no input is an empty object. */
function inputSchemaOf(key: string, schema: StandardSchemaV1 | undefined): Tool["inputSchema"] {
    if (!schema) {
        return { type: "object", properties: {} };
    }
    const props = schema["~standard"] as StandardSchemaV1.Props & {
        jsonSchema?: { input?: (options: { target: string }) => Record<string, unknown> };
    };
    const convert = props.jsonSchema?.input;
    if (typeof convert !== "function") {
        throw new Error(
            `mcp: the input schema of ${key} cannot give JSON Schema (its library, ${props.vendor}, does not implement Standard JSON Schema)`,
        );
    }
    const json = convert({ target: "draft-2020-12" });
    if (json.type !== "object") {
        throw new Error(`mcp: the input of ${key} is not an object: a tool's arguments always are`);
    }
    return json as Tool["inputSchema"];
}

function defaultText(output: unknown): string {
    return typeof output === "string" ? output : (JSON.stringify(output ?? null, null, 2) ?? "null");
}

/** An error as the model reads it: the message, then each invalid field. */
function errorText(payload: RpcErrorPayload): string {
    const issues = (payload.issues ?? []).map(
        (issue) => `- ${issue.path.length > 0 ? issue.path.join(".") : "(input)"}: ${issue.message}`,
    );
    return [payload.message, ...issues].join("\n");
}
