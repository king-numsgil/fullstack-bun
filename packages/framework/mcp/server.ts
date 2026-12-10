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
    type ToolOption,
} from "../rpc/procedure.ts";
import type { StandardSchemaV1 } from "../rpc/schema.ts";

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
     * context for a handler that reports progress or watches for cancellation.
     */
    context: (session: Session, request: Request, call: McpCall) => Ctx | Promise<Ctx>;
    /** Announces a mutation's tags: the RPC server's `invalidate`, so live queries refetch. */
    invalidate?: (tags: readonly string[]) => void;
    /** The endpoint's path; the OAuth server's `resourcePath`. Default "/mcp". */
    path?: string;
    /** Send unexpected error messages to the model. Default: not in production. */
    exposeInternalErrors?: boolean;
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
    /** Aborted when the client cancels the call, or closes the connection it came on. */
    signal: AbortSignal;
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
    text: (output: unknown) => string;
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
 * - a result is text (`tool.text`, else a string as it is or JSON);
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

    /** One MCP server per request: it knows the caller, and builds their context for each call. */
    function serverFor(session: Session, request: Request): Server {
        const server = new Server(
            { name: options.name, version: options.version },
            { capabilities: { tools: {} }, instructions: options.instructions },
        );
        server.setRequestHandler("tools/list", () => ({ tools }));
        server.setRequestHandler("tools/call", async (call, served) => {
            const entry = byName.get(call.params.name);
            if (!entry) {
                throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${call.params.name}`);
            }
            const info: CallInfo = { key: entry.key, kind: entry.procedure.kind, transport: "mcp" };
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
                signal: AbortSignal.any([served.mcpReq.signal, request.signal]),
                client: served.mcpReq.envelope ?? null,
            };
            try {
                const context = await options.context(session, request, mcpCall);
                const result = await runProcedure(entry.procedure, context, call.params.arguments ?? {}, info);
                if (entry.procedure.kind === "mutation") {
                    options.invalidate?.(result.tags);
                }
                return { content: [{ type: "text", text: entry.text(result.data) }] } satisfies CallToolResult;
            } catch (error) {
                if (!(error instanceof RpcError)) {
                    console.error(`MCP tool ${entry.tool.name} failed:`, error);
                }
                const payload = toPayload(error, exposeInternal);
                return {
                    content: [{ type: "text", text: errorText(payload) }],
                    isError: true,
                } satisfies CallToolResult;
            }
        });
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

    return { routes: { [path]: handle }, tools };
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
            text: option.text ?? defaultText,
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
