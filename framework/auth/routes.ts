// The HTTP routes that set and clear the session cookie. They cannot be procedures:
// procedures never see the request, and most calls arrive over the WebSocket, which
// cannot set a cookie.
import { SQL } from "bun";
import { httpStatus, RpcError, toPayload } from "@/framework/rpc/errors.ts";
import { createOriginCheck } from "@/framework/rpc/origin.ts";
import { hashPassword, loginCredentials, newCredentials, passwordChange, verifyPassword } from "./credentials.ts";
import { createAttemptLimiter, type AttemptLimiter } from "./limiter.ts";
import {
    COOKIE_MAX_AGE,
    createSession,
    deleteOtherSessions,
    deleteSession,
    readSession,
    SESSION_COOKIE,
    sessionToken,
    type SessionUser,
} from "./sessions.ts";

export interface AuthRoutesOptions {
    db: SQL;
    /**
     * Called with a session's id when it ends (logout, password change), to close the
     * WebSockets opened with it: pass the RPC server's `disconnect`.
     */
    onSessionEnded?: (sessionId: string) => void;
    /** Mark the cookie `Secure` (HTTPS only). Default: in production. */
    secureCookies?: boolean;
    /** As for the RPC server: pages on other origins allowed to log in. */
    allowedOrigins?: readonly string[];
    /** Failed logins and signups allowed per username or IP. Default: 10 per 15 minutes. */
    limiter?: AttemptLimiter;
}

/** The part of `Bun.Server` the routes use. */
interface ServerLike {
    requestIP(request: Request): { address: string } | null;
}

type Handler = (request: Bun.BunRequest, server: ServerLike) => Promise<Response>;

/**
 * The account routes, to spread into `Bun.serve`'s routes. Each takes a JSON body and
 * answers JSON (errors as `{ error: { code, message, issues } }`, like procedures):
 * - `POST /auth/signup` `{ username, password }`: creates the user and logs in.
 * - `POST /auth/login` `{ username, password }`: logs in, as a new session.
 * - `POST /auth/logout`: ends the session.
 * - `POST /auth/password` `{ current, password }`: changes the password and ends the
 *   user's other sessions.
 *
 * Signup and login answer `{ user: { id, username } }` and set the session cookie
 * (HttpOnly, SameSite=Lax). Browser pages on other origins are refused, as for
 * procedures. Wrong credentials always get the same answer, and too many failures per
 * username or IP get TOO_MANY_REQUESTS (429).
 */
export function createAuthRoutes(options: AuthRoutesOptions): Record<string, { POST: Handler }> {
    const { db } = options;
    const secure = options.secureCookies ?? process.env.NODE_ENV === "production";
    const limiter = options.limiter ?? createAttemptLimiter();
    const originAllowed = createOriginCheck(options.allowedOrigins);

    function route(run: (request: Bun.BunRequest, ip: string) => Promise<unknown>): { POST: Handler } {
        return {
            POST: async (request, server) => {
                try {
                    if (!originAllowed(request)) {
                        throw new RpcError("FORBIDDEN", "Cross-origin request refused");
                    }
                    const ip = server.requestIP(request)?.address ?? "unknown";
                    return Response.json(await run(request, ip));
                } catch (error) {
                    const payload = toPayload(error, process.env.NODE_ENV !== "production");
                    return Response.json({ error: payload }, { status: httpStatus[payload.code] });
                }
            },
        };
    }

    async function body(request: Request): Promise<unknown> {
        try {
            return await request.json();
        } catch {
            throw new RpcError("INVALID_INPUT", "Expected a JSON body");
        }
    }

    /** Ends the request's current session, if it has one. */
    async function endCurrentSession(request: Bun.BunRequest): Promise<void> {
        const session = await readSession(db, sessionToken(request));
        if (session) {
            await deleteSession(db, session.id);
            options.onSessionEnded?.(session.id);
        }
    }

    /** A new session for every login, so a session id known before it (fixation) is worthless. */
    async function startSession(request: Bun.BunRequest, user: SessionUser): Promise<{ user: SessionUser }> {
        await endCurrentSession(request);
        const { token } = await createSession(db, user.id);
        request.cookies.set({
            name: SESSION_COOKIE,
            value: token,
            path: "/",
            httpOnly: true,
            sameSite: "lax",
            secure,
            maxAge: COOKIE_MAX_AGE,
        });
        return { user };
    }

    const tooMany = () => new RpcError("TOO_MANY_REQUESTS", "Too many attempts: try again in a few minutes");

    return {
        "/auth/signup": route(async (request, ip) => {
            const keys = [`signup:ip:${ip}`];
            if (limiter.blocked(keys)) {
                throw tooMany();
            }
            const { username, password } = newCredentials(await body(request));
            limiter.hit(keys);
            const hash = await hashPassword(password);
            let user: SessionUser;
            try {
                user = await db.begin(async (tx) => {
                    const [created] = await tx<SessionUser[]>`
                        insert into users (username) values (${username}) returning id, username, role`;
                    if (!created) {
                        throw new Error("The insert returned no user");
                    }
                    await tx`insert into passwords (user_id, hash) values (${created.id}, ${hash})`;
                    return created;
                });
            } catch (error) {
                // 23505: unique violation, here users_username_key.
                if (error instanceof SQL.PostgresError && error.errno === "23505") {
                    throw new RpcError("CONFLICT", "That username is taken");
                }
                throw error;
            }
            return startSession(request, user);
        }),

        "/auth/login": route(async (request, ip) => {
            const { username, password } = loginCredentials(await body(request));
            const userKey = `login:user:${username.toLowerCase()}`;
            const keys = [userKey, `login:ip:${ip}`];
            if (limiter.blocked(keys)) {
                throw tooMany();
            }
            const [row] = await db<(SessionUser & { hash: string })[]>`
                select u.id, u.username, u.role, p.hash
                from users u join passwords p on p.user_id = u.id
                where lower(u.username) = lower(${username})`;
            // Verified even for an unknown username (against a dummy hash), so the time
            // taken does not tell which usernames exist.
            const valid = await verifyPassword(password, row?.hash);
            if (!row || !valid) {
                limiter.hit(keys);
                throw new RpcError("UNAUTHORIZED", "Wrong username or password");
            }
            limiter.clear(userKey);
            return startSession(request, { id: row.id, username: row.username, role: row.role });
        }),

        "/auth/logout": route(async (request) => {
            await endCurrentSession(request);
            request.cookies.delete({ name: SESSION_COOKIE, path: "/" });
            return { ok: true };
        }),

        "/auth/password": route(async (request) => {
            const session = await readSession(db, sessionToken(request));
            if (!session) {
                throw new RpcError("UNAUTHORIZED", "Log in first");
            }
            const { current, password } = passwordChange(await body(request));
            const key = `password:user:${session.user.id}`;
            if (limiter.blocked([key])) {
                throw tooMany();
            }
            const [row] = await db<{ hash: string }[]>`select hash from passwords where user_id = ${session.user.id}`;
            if (!(await verifyPassword(current, row?.hash))) {
                limiter.hit([key]);
                throw new RpcError("UNAUTHORIZED", "Wrong current password");
            }
            await db`
                update passwords set hash = ${await hashPassword(password)}, updated_at = now()
                where user_id = ${session.user.id}`;
            for (const ended of await deleteOtherSessions(db, session.user.id, session.id)) {
                options.onSessionEnded?.(ended);
            }
            return { ok: true };
        }),
    };
}
