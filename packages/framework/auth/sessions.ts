// Sessions: a random token in a cookie, and only the token's hash in the database.
import type { SQL } from "bun";
import type { Role } from "./roles.ts";

export type { Role } from "./roles.ts";

/** The name of the session cookie. */
export const SESSION_COOKIE = "session";
/** A session ends after this long without use. */
export const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;
/** The cookie outlives any session: the database decides when one ends. 400 days is the most browsers keep. */
export const COOKIE_MAX_AGE = 400 * 86_400;

/** Who a session belongs to, as procedures see it in `ctx.user` (and the browser in `auth.me`). */
export interface SessionUser {
    id: number;
    username: string;
    role: Role;
}

export interface Session {
    /** The token's SHA-256, in hex: the row's key, safe to log or to group sockets by. */
    id: string;
    user: SessionUser;
}

/** 32 random bytes as base64url: 43 characters. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The session id for a token: a leaked sessions table gives no usable token. */
export function sessionIdOf(token: string): string {
    return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

/** The session token from a request's Cookie header, if it holds a well-formed one. */
export function sessionToken(request: Request): string | null {
    const token = new Bun.CookieMap(request.headers.get("cookie") ?? "").get(SESSION_COOKIE);
    return token !== null && TOKEN.test(token) ? token : null;
}

/** Creates a session for the user; resolves with the token for the cookie. */
export async function createSession(db: SQL, userId: number): Promise<{ token: string; id: string }> {
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const id = sessionIdOf(token);
    // Expired sessions of this user go as a new one starts.
    await db`delete from sessions where user_id = ${userId} and expires_at < now()`;
    await db`
        insert into sessions (id, user_id, expires_at)
        values (${id}, ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
    return { token, id };
}

/**
 * The live session for a token, or null when it is unknown or expired. A session used
 * after half its lifetime is extended to the full lifetime again, so an active user
 * stays logged in and an idle one is logged out after SESSION_DAYS.
 */
export async function readSession(db: SQL, token: string | null): Promise<Session | null> {
    if (token === null) {
        return null;
    }
    const id = sessionIdOf(token);
    const [row] = await db<{ userId: number; username: string; role: Role; expiresAt: Date }[]>`
        select u.id as "userId", u.username, u.role, s.expires_at as "expiresAt"
        from sessions s join users u on u.id = s.user_id
        where s.id = ${id} and s.kind = 'browser' and s.expires_at > now()`;
    if (!row) {
        return null;
    }
    if (row.expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * DAY_MS) {
        await db`update sessions set expires_at = now() + make_interval(days => ${SESSION_DAYS}) where id = ${id}`;
    }
    return { id, user: { id: row.userId, username: row.username, role: row.role } };
}

/** Ends one session. */
export async function deleteSession(db: SQL, id: string): Promise<void> {
    await db`delete from sessions where id = ${id}`;
}

/** Ends the request's browser session, if it has one, and tells `onSessionEnded`. */
export async function endRequestSession(
    db: SQL,
    request: Request,
    onSessionEnded?: (sessionId: string) => void,
): Promise<void> {
    const session = await readSession(db, sessionToken(request));
    if (session) {
        await deleteSession(db, session.id);
        onSessionEnded?.(session.id);
    }
}

/**
 * Logs the request's browser in as the user: the current session ends and a new one
 * starts, so a session id known before the login (fixation) is worthless. The cookie is
 * set through `request.cookies`, which Bun applies to the route's response.
 */
export async function startBrowserSession(
    db: SQL,
    request: Bun.BunRequest,
    userId: number,
    options: { secure: boolean; onSessionEnded?: (sessionId: string) => void },
): Promise<void> {
    await endRequestSession(db, request, options.onSessionEnded);
    const { token } = await createSession(db, userId);
    request.cookies.set({
        name: SESSION_COOKIE,
        value: token,
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: options.secure,
        maxAge: COOKIE_MAX_AGE,
    });
}

/**
 * Deletes every expired session (OAuth grants included) and expired OAuth token, of all
 * users; resolves with how many sessions. Expired ones already let nobody in, and a user's
 * own are deleted when they log in again: this is for those who never come back. Run it on
 * a schedule (`Bun.cron("@daily", ...)` in the app's `server.ts`).
 */
export async function deleteExpiredSessions(db: SQL): Promise<number> {
    const rows = await db<{ id: string }[]>`delete from sessions where expires_at < now() returning id`;
    await db`delete from oauth_tokens where expires_at < now()`;
    return rows.length;
}

/** Ends every session of the user except `keep`, OAuth grants included; resolves with the ids it ended. */
export async function deleteOtherSessions(db: SQL, userId: number, keep: string): Promise<string[]> {
    const rows = await db<{ id: string }[]>`
        delete from sessions where user_id = ${userId} and id <> ${keep} returning id`;
    return rows.map((row) => row.id);
}
