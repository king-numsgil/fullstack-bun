// Mounts a router on Bun.serve twice: as RPC-over-HTTP routes and over one WebSocket.
// Invalidations are published here, whichever transport ran the mutation.
import { decode, encode, SEROVAL_MEDIA_TYPE } from "./codec.ts";
import { runProcedure } from "./core.ts";
import { httpStatus, RpcError, toPayload } from "./errors.ts";
import type { AnyProcedure, Router } from "./procedure.ts";
import { topicFor, type ClientMessage, type ServerMessage } from "./protocol.ts";

/** What each WebSocket connection carries: the context built once, from its upgrade request. */
export interface SocketData<Ctx> {
    ctx: Ctx;
}

export interface RpcServerOptions<R extends Router, Ctx> {
    procedures: R;
    /** Builds the handler context from the HTTP request (for sockets: the upgrade request). */
    context: (request: Request) => Ctx | Promise<Ctx>;
    /** Default "/api": procedures live at `<prefix>/<namespace>/<name>`. */
    prefix?: string;
    /** Default "/_rpc". */
    socketPath?: string;
    /** Send unexpected error messages to clients. Default: not in production. */
    exposeInternalErrors?: boolean;
}

type Server<Ctx> = Bun.Server<SocketData<Ctx>>;
type RouteHandler<Ctx> = (request: Request, server: Server<Ctx>) => Response | Promise<Response>;
type UpgradeHandler<Ctx> = (request: Request, server: Server<Ctx>) => Promise<Response | undefined>;
type MethodRoutes<Ctx> = { GET: RouteHandler<Ctx>; POST: RouteHandler<Ctx> };

/**
 * Serves your procedures from `Bun.serve`, over HTTP and over one WebSocket at once.
 *
 * Returns three things:
 * - `routes`: spread into `Bun.serve`'s routes. One route per procedure at
 *   `/api/<namespace>/<name>`, a JSON 404 for unknown procedures under `/api/`, and
 *   the WebSocket endpoint (`/_rpc`). Your own routes still take precedence.
 * - `websocket`: pass as `Bun.serve`'s `websocket` option.
 * - `invalidate(tags)`: announce a change yourself, for example from a webhook route.
 *
 * HTTP speaks plain JSON by default. A client that sends
 * `Accept: application/vnd.seroval+json` gets seroval instead (Dates stay Dates), and
 * may send its input the same way with a matching `Content-Type`.
 *
 * Create one per `Bun.serve` call: invalidations go out through that server.
 *
 * @example
 * const rpc = createRpcServer({ procedures, context: (request) => ({ user: getUser(request) }) });
 * Bun.serve({ routes: { ...rpc.routes, "/*": index }, websocket: rpc.websocket });
 */
export function createRpcServer<R extends Router, Ctx>(options: RpcServerOptions<R, Ctx>) {
    const prefix = options.prefix ?? "/api";
    const socketPath = options.socketPath ?? "/_rpc";
    const exposeInternal = options.exposeInternalErrors ?? process.env.NODE_ENV !== "production";
    let server: Server<Ctx> | null = null;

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

    async function execute(procedure: AnyProcedure, ctx: Ctx, input: unknown) {
        const result = await runProcedure(procedure, ctx, input);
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

    function httpHandler(procedure: AnyProcedure): RouteHandler<Ctx> {
        return async (request, srv) => {
            server ??= srv;
            try {
                const input = await readInput(request);
                const ctx = await options.context(request);
                const { data } = await execute(procedure, ctx, input);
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
    for (const [key, procedure] of Object.entries(options.procedures)) {
        const segments = [procedure.namespace, procedure.name ?? key].filter((s) => s !== undefined);
        const path = `${prefix}/${segments.join("/")}`;
        if (path in routes) {
            throw new Error(`rpc: two procedures map to ${path}`);
        }
        const handler = httpHandler(procedure);
        // Queries also accept POST, for inputs too large for a query string.
        routes[path] = { GET: procedure.kind === "query" ? handler : methodNotAllowed, POST: handler };
    }
    // Unknown procedures get a JSON 404 instead of falling through to an SPA route.
    routes[`${prefix}/*`] = () => errorResponse(new RpcError("NOT_FOUND", "No such procedure"));

    routes[socketPath] = async (request, srv) => {
        server ??= srv;
        const ctx = await options.context(request);
        if (srv.upgrade(request, { data: { ctx } })) {
            return undefined;
        }
        return new Response("Expected a WebSocket upgrade", { status: 426 });
    };

    const websocket: Bun.WebSocketHandler<SocketData<Ctx>> = {
        data: {} as SocketData<Ctx>,
        async message(ws, raw) {
            let message: ClientMessage;
            try {
                message = JSON.parse(typeof raw === "string" ? raw : raw.toString());
            } catch {
                return;
            }
            if (message.t === "sub") {
                for (const tag of message.tags) {
                    ws.subscribe(topicFor(tag));
                }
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
                const procedure = Object.hasOwn(options.procedures, message.key)
                    ? options.procedures[message.key]
                    : undefined;
                if (!procedure) {
                    throw new RpcError("NOT_FOUND", `No such procedure: ${message.key}`);
                }
                const input = message.input === undefined ? undefined : decode(message.input);
                const { data, tags } = await execute(procedure, ws.data.ctx, input);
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

    return { routes, websocket, invalidate };
}
