// Mounts a procedure tree on Bun.serve twice: as RPC-over-HTTP routes and over one
// WebSocket. Invalidations are published here, whichever transport ran the mutation.
import { decode, encode, SEROVAL_MEDIA_TYPE } from "./codec.ts";
import { runProcedure } from "./core.ts";
import { httpStatus, RpcError, toPayload } from "./errors.ts";
import {
    flattenProcedures,
    type AnyProcedure,
    type CallInfo,
    type ProcedureTree,
    type ProcedureTreeFor,
} from "./procedure.ts";
import { createOriginCheck } from "./origin.ts";
import { topicFor, type ClientMessage, type ServerMessage } from "./protocol.ts";

/** What each WebSocket connection carries: the context built once, from its upgrade request. */
export interface SocketData<Ctx> {
    ctx: Ctx;
    /** From `socketGroups`: what `disconnect()` closes it by. */
    groups: readonly string[];
}

/** The close code sent by `disconnect()`. The client reconnects, with a fresh context. */
export const DISCONNECTED_BY_SERVER = 4000;

export interface RpcServerOptions<R extends ProcedureTree, Ctx> {
    /**
     * The procedure tree: `todos.add` is served at `<prefix>/todos/add`. Every procedure
     * must accept the context `context` builds (or sit behind middleware that turns it
     * into what the procedure expects): this is checked when type checking.
     */
    procedures: R & ProcedureTreeFor<Ctx>;
    /** Builds the handler context from the HTTP request (for sockets: the upgrade request). */
    context: (request: Request) => Ctx | Promise<Ctx>;
    /** Default "/api". */
    prefix?: string;
    /** Default "/_rpc". */
    socketPath?: string;
    /** Send unexpected error messages to clients. Default: not in production. */
    exposeInternalErrors?: boolean;
    /**
     * Browser pages allowed to open the WebSocket and POST to procedures, as origins
     * ("https://app.example.com"). The server's own origin is always allowed, PUBLIC_ORIGIN
     * included (behind a proxy, set that rather than listing it here). Requests without an
     * Origin header (curl, servers, scripts) are not browsers acting for a user, and are
     * let through.
     */
    allowedOrigins?: readonly string[];
    /**
     * Puts each WebSocket in groups, from its context (`session:<id>`, `user:<id>`), so
     * that `disconnect(group)` can close them all. A socket's context is built once, when
     * it opens: after a logout or a role change, closing the sockets makes their clients
     * reconnect with a context that reflects it.
     */
    socketGroups?: (ctx: Ctx) => readonly string[];
}

type Server<Ctx> = Bun.Server<SocketData<Ctx>>;
type RouteHandler<Ctx> = (request: Request, server: Server<Ctx>) => Response | Promise<Response>;
type UpgradeHandler<Ctx> = (request: Request, server: Server<Ctx>) => Promise<Response | undefined>;
type MethodRoutes<Ctx> = { GET: RouteHandler<Ctx>; POST: RouteHandler<Ctx> };

/**
 * Serves your procedures from `Bun.serve`, over HTTP and over one WebSocket at once.
 *
 * Returns five things:
 * - `routes`: spread into `Bun.serve`'s routes. One route per procedure, following
 *   the tree (`todos.add` at `/api/todos/add`), a JSON 404 for unknown procedures
 *   under `/api/`, and the WebSocket endpoint (`/_rpc`). Your own routes still take
 *   precedence.
 * - `websocket`: pass as `Bun.serve`'s `websocket` option.
 * - `invalidate(tags)`: announce a change yourself, for example from a webhook route.
 * - `push(tag, data)`: send data (any seroval value) to the sockets that hear the tag's
 *   invalidations, for what changes too often to refetch (a reply streaming in). Clients
 *   read it with `onPush`. Nothing is kept: a socket subscribed later, or reconnecting,
 *   gets only what is pushed from then on, so pair it with a live query that returns
 *   the state so far.
 * - `disconnect(group)`: close every socket `socketGroups` put in that group.
 *
 * Live queries: a socket hears about a tag only after running a live query (`live` in
 * its call) that succeeded and returned that tag. The server subscribes it then; a client
 * cannot subscribe on its own. So reading a tag's invalidations takes the same rights as
 * reading its data, with no second set of rules.
 *
 * HTTP speaks plain JSON by default. A client that sends
 * `Accept: application/vnd.seroval+json` gets seroval instead (Dates stay Dates), and
 * may send its input the same way with a matching `Content-Type`.
 *
 * Browser pages from other origins are refused (the WebSocket and every POST), unless
 * listed in `allowedOrigins`. Behind a proxy that terminates HTTPS, set PUBLIC_ORIGIN.
 *
 * Create one per `Bun.serve` call: invalidations go out through that server.
 *
 * @example
 * const rpc = createRpcServer({ procedures, context: (request) => ({ user: getUser(request) }) });
 * Bun.serve({ routes: { ...rpc.routes, "/*": index }, websocket: rpc.websocket });
 */
export function createRpcServer<R extends ProcedureTree, Ctx>(options: RpcServerOptions<R, Ctx>) {
    const prefix = options.prefix ?? "/api";
    const socketPath = options.socketPath ?? "/_rpc";
    const exposeInternal = options.exposeInternalErrors ?? process.env.NODE_ENV !== "production";
    const flat = flattenProcedures(options.procedures);
    /** WebSocket calls name procedures by dotted key: "todos.add". */
    const byKey = new Map(flat.map(({ key, procedure }) => [key, procedure]));
    let server: Server<Ctx> | null = null;
    // Cross-origin GETs are not checked: queries change nothing, and CORS keeps the
    // answer from the other page.
    const originAllowed = createOriginCheck(options.allowedOrigins);
    const groups = new Map<string, Set<Bun.ServerWebSocket<SocketData<Ctx>>>>();

    function disconnect(group: string): void {
        for (const ws of groups.get(group) ?? []) {
            ws.close(DISCONNECTED_BY_SERVER, "Disconnected by the server");
        }
    }

    /** Publish to every socket subscribed to any of the tags, the caller's own included. */
    function invalidate(tags: readonly string[]): void {
        if (!server) {
            return;
        }
        for (const tag of new Set(tags)) {
            const message: ServerMessage = { t: "invalidate", tags: [tag] };
            server.publish(topicFor(tag), JSON.stringify(message));
        }
    }

    /** Send data to every socket subscribed to the tag, the same ones its invalidations reach. */
    function push(tag: string, data: unknown): void {
        if (!server) {
            return;
        }
        const message: ServerMessage = { t: "push", tag, data: encode(data) };
        server.publish(topicFor(tag), JSON.stringify(message));
    }

    async function execute(procedure: AnyProcedure, ctx: Ctx, input: unknown, call: CallInfo) {
        const result = await runProcedure(procedure, ctx, input, call);
        if (procedure.kind === "mutation") {
            invalidate(result.tags);
        }
        return result;
    }

    function errorResponse(error: unknown): Response {
        const payload = toPayload(error, exposeInternal);
        return Response.json({ error: payload }, { status: httpStatus[payload.code] });
    }

    const wantsSeroval = (header: string | null) => header?.includes(SEROVAL_MEDIA_TYPE) ?? false;

    /**
     * Plain JSON by default, so curl and other languages just work. A body sent
     * with `Content-Type: application/vnd.seroval+json` is decoded as a seroval tree.
     */
    async function readInput(request: Request): Promise<unknown> {
        let parsed: unknown;
        try {
            if (request.method === "GET") {
                const param = new URL(request.url).searchParams.get("input");
                return param === null ? undefined : JSON.parse(param);
            }
            const body = await request.text();
            if (body === "") {
                return undefined;
            }
            parsed = JSON.parse(body);
        } catch {
            throw new RpcError("INVALID_INPUT", "Input is not valid JSON");
        }
        return wantsSeroval(request.headers.get("content-type")) ? decode(parsed) : parsed;
    }

    /** JSON by default; a seroval tree for clients that send `Accept: application/vnd.seroval+json`. */
    function writeOutput(request: Request, data: unknown): Response {
        if (wantsSeroval(request.headers.get("accept"))) {
            return new Response(JSON.stringify(encode(data)), {
                headers: { "Content-Type": SEROVAL_MEDIA_TYPE },
            });
        }
        return Response.json(data ?? null);
    }

    function httpHandler(key: string, procedure: AnyProcedure): RouteHandler<Ctx> {
        const call: CallInfo = { key, kind: procedure.kind, transport: "http" };
        return async (request, srv) => {
            server ??= srv;
            try {
                if (request.method === "POST" && !originAllowed(request)) {
                    throw new RpcError("FORBIDDEN", "Cross-origin call refused");
                }
                const input = await readInput(request);
                const ctx = await options.context(request);
                const { data } = await execute(procedure, ctx, input, call);
                return writeOutput(request, data);
            } catch (error) {
                return errorResponse(error);
            }
        };
    }

    const methodNotAllowed: RouteHandler<Ctx> = () => {
        const response = errorResponse(new RpcError("METHOD_NOT_ALLOWED", "Mutations only accept POST"));
        response.headers.set("Allow", "POST");
        return response;
    };

    const routes: Record<string, MethodRoutes<Ctx> | RouteHandler<Ctx> | UpgradeHandler<Ctx>> = {};
    for (const { key, path: segments, procedure } of flat) {
        const path = `${prefix}/${segments.join("/")}`;
        const handler = httpHandler(key, procedure);
        // Queries also accept POST, for inputs too large for a query string.
        routes[path] = { GET: procedure.kind === "query" ? handler : methodNotAllowed, POST: handler };
    }
    // Unknown procedures get a JSON 404 instead of falling through to an SPA route.
    routes[`${prefix}/*`] = () => errorResponse(new RpcError("NOT_FOUND", "No such procedure"));

    routes[socketPath] = async (request, srv) => {
        server ??= srv;
        if (!originAllowed(request)) {
            return new Response("Cross-origin WebSocket refused", { status: 403 });
        }
        const ctx = await options.context(request);
        const groups = options.socketGroups?.(ctx) ?? [];
        if (srv.upgrade(request, { data: { ctx, groups } })) {
            return undefined;
        }
        return new Response("Expected a WebSocket upgrade", { status: 426 });
    };

    const websocket: Bun.WebSocketHandler<SocketData<Ctx>> = {
        data: {} as SocketData<Ctx>,
        open(ws) {
            for (const group of ws.data.groups) {
                let members = groups.get(group);
                if (!members) {
                    members = new Set();
                    groups.set(group, members);
                }
                members.add(ws);
            }
        },
        close(ws) {
            for (const group of ws.data.groups) {
                const members = groups.get(group);
                if (members?.delete(ws) && members.size === 0) {
                    groups.delete(group);
                }
            }
        },
        async message(ws, raw) {
            let message: ClientMessage;
            try {
                message = JSON.parse(typeof raw === "string" ? raw : raw.toString());
            } catch {
                return;
            }
            if (message.t === "unsub") {
                for (const tag of message.tags) {
                    ws.unsubscribe(topicFor(tag));
                }
                return;
            }
            let reply: ServerMessage;
            try {
                const procedure = byKey.get(message.key);
                if (!procedure) {
                    throw new RpcError("NOT_FOUND", `No such procedure: ${message.key}`);
                }
                const input = message.input === undefined ? undefined : decode(message.input);
                const call: CallInfo = { key: message.key, kind: procedure.kind, transport: "socket" };
                const { data, tags } = await execute(procedure, ws.data.ctx, input, call);
                if (procedure.kind === "query" && message.live) {
                    // The query was allowed and succeeded: its tags are now this socket's to hear.
                    for (const tag of tags) {
                        ws.subscribe(topicFor(tag));
                    }
                }
                reply = {
                    t: "result",
                    id: message.id,
                    ok: true,
                    data: encode(data),
                    tags: procedure.kind === "query" ? tags : [],
                };
            } catch (error) {
                reply = { t: "result", id: message.id, ok: false, error: toPayload(error, exposeInternal) };
            }
            ws.send(JSON.stringify(reply));
        },
    };

    return { routes, websocket, invalidate, push, disconnect };
}
