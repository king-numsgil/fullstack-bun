// Middleware and the Origin check, on a small server of its own, over both transports.
import { afterAll, beforeAll, expect, test } from "bun:test";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { chain, createOriginCheck, createProcedures, createRpcServer, guard } from "@numsgil/framework/server";
import type { ServerMessage } from "@numsgil/framework/testing";

interface BaseContext {
    token: string | null;
}
interface AuthedContext extends BaseContext {
    user: string;
}
interface AdminContext extends AuthedContext {
    admin: true;
}

/** What ran, in order, for the last calls. */
const log: string[] = [];

const base = createProcedures<BaseContext>();
const authed = createProcedures<AuthedContext>();

const timing = base.middleware(async ({ ctx, call, next }) => {
    log.push(`timing:${call.transport}:${call.key}`);
    const result = await next(ctx);
    log.push("timing:after");
    return result;
});
const requireUser = base.middleware<AuthedContext>(async ({ ctx, next }) => {
    log.push("user");
    if (!ctx.token) {
        throw new RpcError("UNAUTHORIZED", "Log in first");
    }
    return next({ ...ctx, user: ctx.token });
});
const requireAdmin = authed.middleware<AdminContext>(async ({ ctx, next }) => {
    log.push("admin");
    if (ctx.user !== "admin") {
        throw new RpcError("FORBIDDEN", "Admins only");
    }
    return next({ ...ctx, admin: true });
});
const forgetful = base.middleware(async () => {
    // Neither calls next() nor throws: a bug the server must not turn into a silent success.
    return undefined as never;
});

const procedures = {
    ping: guard(
        timing,
        base.query({
            handler: () => {
                log.push("handler");
                return "pong";
            },
        }),
    ),
    me: guard(
        timing,
        guard(
            requireUser,
            authed.query({
                handler: (ctx) => {
                    log.push("handler");
                    return ctx.user;
                },
            }),
        ),
    ),
    double: guard(
        requireUser,
        authed.query({ input: z.object({ n: z.number() }), handler: (_ctx, input) => input.n * 2 }),
    ),
    admin: {
        run: guard(
            requireUser,
            guard(requireAdmin, createProcedures<AdminContext>().mutation({ handler: (ctx) => ctx.admin })),
        ),
    },
    broken: guard(forgetful, base.query({ handler: () => "unreachable" })),
    // What a _middleware.ts exporting chain(timing, requireUser, requireAdmin) turns into.
    chained: guard(
        chain(timing, requireUser, requireAdmin),
        createProcedures<AdminContext>().query({
            handler: (ctx) => {
                log.push("handler");
                return `${ctx.user} is admin: ${ctx.admin}`;
            },
        }),
    ),
    brokenChain: guard(chain(timing, forgetful), base.query({ handler: () => "unreachable" })),
};

let server: Bun.Server<unknown>;

beforeAll(() => {
    const rpc = createRpcServer({
        procedures,
        context: (request): BaseContext => ({ token: request.headers.get("x-token") }),
        allowedOrigins: ["https://friend.example"],
    });
    server = Bun.serve({ port: 0, routes: rpc.routes, websocket: rpc.websocket }) as Bun.Server<unknown>;
});

afterAll(async () => {
    await server.stop(true);
});

const http = (path: string, init: RequestInit = {}) => fetch(new URL(path, server.url), { method: "POST", ...init });
const errorCode = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

/** Bun's WebSocket accepts headers; the DOM lib in tsconfig hides that constructor. */
const BunWebSocket = WebSocket as unknown as new (url: URL, options: Bun.WebSocketOptions) => WebSocket;

/** A socket with the given headers (a Bun extension), and a call() that awaits its reply. */
async function connect(headers: Record<string, string>) {
    const url = new URL("/_rpc", server.url);
    url.protocol = "ws:";
    const socket = new BunWebSocket(url, { headers });
    await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", () => reject(new Error("socket refused")), { once: true });
    });
    let nextId = 1;
    const call = (key: string) =>
        new Promise<ServerMessage>((resolve) => {
            const id = nextId++;
            const onMessage = (event: MessageEvent) => {
                const message = JSON.parse(String(event.data)) as ServerMessage;
                if (message.t === "result" && message.id === id) {
                    socket.removeEventListener("message", onMessage);
                    resolve(message);
                }
            };
            socket.addEventListener("message", onMessage);
            socket.send(JSON.stringify({ t: "call", id, key }));
        });
    return { socket, call };
}

test("over HTTP, a middleware refuses the call or hands a narrower context to the procedure", async () => {
    const refused = await http("/api/me");
    expect(refused.status).toBe(401);
    expect(await errorCode(refused)).toBe("UNAUTHORIZED");

    log.length = 0;
    const allowed = await http("/api/me", { headers: { "x-token": "ada" } });
    expect(await allowed.json()).toBe("ada");
    // Outermost first, the procedure last, then code after next().
    expect(log).toEqual(["timing:http:me", "user", "handler", "timing:after"]);
});

test("nested folders run their middleware in order, each narrowing for the next", async () => {
    log.length = 0;
    const notAdmin = await http("/api/admin/run", { headers: { "x-token": "bob" } });
    expect(notAdmin.status).toBe(403);
    expect(log).toEqual(["user", "admin"]);

    expect(await (await http("/api/admin/run", { headers: { "x-token": "admin" } })).json()).toBe(true);
});

test("middleware runs before input validation", async () => {
    // Invalid input and no token: the caller learns it must log in, not what the input looks like.
    const response = await http("/api/double", { body: JSON.stringify({ n: "two" }) });
    expect(response.status).toBe(401);
    const valid = await http("/api/double", { headers: { "x-token": "ada" }, body: JSON.stringify({ n: 21 }) });
    expect(await valid.json()).toBe(42);
});

test("a middleware that neither calls next() nor throws is an internal error, not a silent success", async () => {
    const response = await http("/api/broken");
    expect(response.status).toBe(500);
    expect(await errorCode(response)).toBe("INTERNAL");
});

test("chain() runs its middlewares in order as one, and any of them can refuse", async () => {
    log.length = 0;
    const allowed = await http("/api/chained", { headers: { "x-token": "admin" } });
    expect(await allowed.json()).toBe("admin is admin: true");
    expect(log).toEqual(["timing:http:chained", "user", "admin", "handler", "timing:after"]);

    log.length = 0;
    const refused = await http("/api/chained", { headers: { "x-token": "bob" } });
    expect(refused.status).toBe(403);
    // timing's code after next() did not run: the call stopped at requireAdmin.
    expect(log).toEqual(["timing:http:chained", "user", "admin"]);

    // A step that forgets next() is still caught inside a chain.
    expect(await errorCode(await http("/api/brokenChain"))).toBe("INTERNAL");
});

test("over the WebSocket, the same middleware runs on every message", async () => {
    const anonymous = await connect({});
    const refused = await anonymous.call("me");
    expect(refused.t === "result" && !refused.ok && refused.error.code).toBe("UNAUTHORIZED");
    anonymous.socket.close();

    const ada = await connect({ "x-token": "ada" });
    log.length = 0;
    const allowed = await ada.call("me");
    expect(allowed.t === "result" && allowed.ok).toBe(true);
    expect(log).toEqual(["timing:socket:me", "user", "handler", "timing:after"]);
    const notAdmin = await ada.call("admin.run");
    expect(notAdmin.t === "result" && !notAdmin.ok && notAdmin.error.code).toBe("FORBIDDEN");
    ada.socket.close();
});

test("browser pages from other origins cannot POST or open the WebSocket", async () => {
    const evil = { origin: "https://evil.example", "x-token": "admin" };
    const post = await http("/api/admin/run", { headers: evil });
    expect(post.status).toBe(403);
    expect(await errorCode(post)).toBe("FORBIDDEN");
    await expect(connect(evil)).rejects.toThrow("socket refused");

    // The server's own pages, listed origins, and clients that send no Origin are fine.
    const self = new URL(server.url).origin;
    expect((await http("/api/ping", { headers: { origin: self } })).status).toBe(200);
    expect((await http("/api/ping", { headers: { origin: "https://friend.example" } })).status).toBe(200);
    expect((await http("/api/ping")).status).toBe(200);
    (await connect({ origin: "https://friend.example" })).socket.close();
    // A cross-origin GET of a query changes nothing, so it is not refused.
    expect((await fetch(new URL("/api/ping", server.url), { headers: evil })).status).toBe(200);
});

test("PUBLIC_ORIGIN is the site's own origin in every origin check, and must be an origin alone", () => {
    const before = process.env.PUBLIC_ORIGIN;
    // Behind a proxy: the server sees http://, the browser says https://.
    const proxied = (origin: string) =>
        new Request("http://127.0.0.1:4747/auth/logout", { method: "POST", headers: { origin } });
    try {
        delete process.env.PUBLIC_ORIGIN;
        expect(createOriginCheck()(proxied("https://site.example"))).toBe(false);

        process.env.PUBLIC_ORIGIN = "https://site.example";
        const check = createOriginCheck(["https://friend.example"]);
        expect(check(proxied("https://site.example"))).toBe(true);
        expect(check(proxied("https://friend.example"))).toBe(true);
        expect(check(proxied("http://127.0.0.1:4747"))).toBe(true);
        expect(check(proxied("https://evil.example"))).toBe(false);

        process.env.PUBLIC_ORIGIN = "https://site.example/";
        expect(() => createOriginCheck()).toThrow("origin alone");
        process.env.PUBLIC_ORIGIN = "site.example";
        expect(() => createOriginCheck()).toThrow();
    } finally {
        if (before === undefined) {
            delete process.env.PUBLIC_ORIGIN;
        } else {
            process.env.PUBLIC_ORIGIN = before;
        }
    }
});
