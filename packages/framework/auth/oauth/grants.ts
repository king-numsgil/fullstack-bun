// OAuth grants in the database: a grant is a `sessions` row of kind 'oauth', and its tokens
// are `oauth_tokens` rows, stored as SHA-256 hashes like session tokens. Access tokens are
// short-lived; a refresh token works once and is replaced by the next (rotation), and one
// that comes back after use ends its grant (someone copied it).
import type { SQL } from "bun";
import type { Role } from "../roles.ts";
import { SESSION_DAYS, sessionIdOf, type Session } from "../sessions.ts";
import { OAuthError, randomToken } from "./protocol.ts";

/** What a new grant is for: who allowed which client, to do what, where. */
export interface NewGrant {
    userId: number;
    clientId: string;
    clientHost: string;
    scope: string;
    resource: string;
}

/** What the token endpoint answers. */
export interface IssuedTokens {
    accessToken: string;
    refreshToken: string;
    /** Seconds the access token lasts. */
    expiresIn: number;
    scope: string;
}

/** A grant as its user sees it in a list of connected apps. */
export interface Grant {
    id: string;
    clientId: string;
    clientHost: string;
    scope: string;
    createdAt: Date;
    expiresAt: Date;
}

/** A spent refresh token is kept this long, to recognize it if it comes back. */
const SPENT_KEPT = "1 day";

/** Adds an access token and a refresh token to the grant `sessionId`. */
async function issue(db: SQL, sessionId: string, scope: string, accessSeconds: number): Promise<IssuedTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    await db`
        insert into oauth_tokens (hash, session_id, kind, expires_at) values
            (${sessionIdOf(accessToken)}, ${sessionId}, 'access', now() + make_interval(secs => ${accessSeconds})),
            (${sessionIdOf(refreshToken)}, ${sessionId}, 'refresh', now() + make_interval(days => ${SESSION_DAYS}))`;
    return { accessToken, refreshToken, expiresIn: accessSeconds, scope };
}

/** Creates a grant (from an authorization code) and its first tokens. */
export async function createGrant(db: SQL, grant: NewGrant, accessSeconds: number): Promise<IssuedTokens> {
    return db.begin(async (tx) => {
        // The id only names the row: no token is derived from it.
        const id = sessionIdOf(randomToken());
        await tx`
            insert into sessions (id, user_id, expires_at, kind, client_id, client_host, scope, resource)
            values (${id}, ${grant.userId}, now() + make_interval(days => ${SESSION_DAYS}), 'oauth',
                ${grant.clientId}, ${grant.clientHost}, ${grant.scope}, ${grant.resource})`;
        return issue(tx, id, grant.scope, accessSeconds);
    });
}

interface RefreshRow {
    sessionId: string;
    usedAt: Date | null;
    expired: boolean;
    clientId: string;
    resource: string;
    scope: string;
}

/**
 * Exchanges a refresh token for new tokens, and extends the grant (it ends after
 * SESSION_DAYS unused, like a browser session). `invalid_grant` when the token is unknown,
 * expired, another client's or for another resource; a spent one ends the whole grant.
 */
export async function refreshGrant(
    db: SQL,
    refreshToken: string,
    request: { clientId: string; resource: string },
    accessSeconds: number,
): Promise<IssuedTokens> {
    const outcome = await db.begin(async (tx): Promise<IssuedTokens | "reused" | "invalid"> => {
        const [row] = await tx<RefreshRow[]>`
            select t.session_id as "sessionId", t.used_at as "usedAt",
                (t.expires_at < now() or s.expires_at < now()) as expired,
                s.client_id as "clientId", s.resource, s.scope
            from oauth_tokens t join sessions s on s.id = t.session_id
            where t.hash = ${sessionIdOf(refreshToken)} and t.kind = 'refresh' and s.kind = 'oauth'
            for update of t`;
        if (!row) {
            return "invalid";
        }
        if (row.usedAt !== null) {
            await tx`delete from sessions where id = ${row.sessionId}`;
            return "reused";
        }
        if (row.expired || row.clientId !== request.clientId || row.resource !== request.resource) {
            return "invalid";
        }
        await tx`
            update oauth_tokens set used_at = now(), expires_at = now() + ${SPENT_KEPT}::interval
            where hash = ${sessionIdOf(refreshToken)}`;
        await tx`
            update sessions set expires_at = now() + make_interval(days => ${SESSION_DAYS})
            where id = ${row.sessionId}`;
        return issue(tx, row.sessionId, row.scope, accessSeconds);
    });
    if (outcome === "reused") {
        throw new OAuthError("invalid_grant", "This refresh token was already used: the grant has ended");
    }
    if (outcome === "invalid") {
        throw new OAuthError("invalid_grant", "Unknown, expired or mismatched refresh token");
    }
    return outcome;
}

/** The session an access token gives, at `resource` (the token's audience), or null. */
export async function readGrantSession(db: SQL, accessToken: string, resource: string): Promise<Session | null> {
    const [row] = await db<{ sessionId: string; userId: number; username: string; role: Role }[]>`
        select s.id as "sessionId", u.id as "userId", u.username, u.role
        from oauth_tokens t join sessions s on s.id = t.session_id join users u on u.id = s.user_id
        where t.hash = ${sessionIdOf(accessToken)} and t.kind = 'access' and t.expires_at > now()
            and s.kind = 'oauth' and s.expires_at > now() and s.resource = ${resource}`;
    return row ? { id: row.sessionId, user: { id: row.userId, username: row.username, role: row.role } } : null;
}

/** A grant's session by its id, while the grant lasts, or null (expired, revoked, not a grant). */
export async function readGrantSessionById(db: SQL, id: string): Promise<Session | null> {
    const [row] = await db<{ sessionId: string; userId: number; username: string; role: Role }[]>`
        select s.id as "sessionId", u.id as "userId", u.username, u.role
        from sessions s join users u on u.id = s.user_id
        where s.id = ${id} and s.kind = 'oauth' and s.expires_at > now()`;
    return row ? { id: row.sessionId, user: { id: row.userId, username: row.username, role: row.role } } : null;
}

/** Ends the grant a token (access or refresh) belongs to; nothing when it is unknown (RFC 7009). */
export async function revokeToken(db: SQL, token: string): Promise<void> {
    await db`
        delete from sessions
        where kind = 'oauth' and id = (select session_id from oauth_tokens where hash = ${sessionIdOf(token)})`;
}

/** The user's live grants, newest first: for a page listing the apps connected to their account. */
export async function listGrants(db: SQL, userId: number): Promise<Grant[]> {
    return db<Grant[]>`
        select id, client_id as "clientId", client_host as "clientHost", scope,
            created_at as "createdAt", expires_at as "expiresAt"
        from sessions
        where user_id = ${userId} and kind = 'oauth' and expires_at > now()
        order by created_at desc`;
}

/** Ends one of the user's grants; resolves with whether there was one. */
export async function revokeGrant(db: SQL, userId: number, id: string): Promise<boolean> {
    const rows = await db<{ id: string }[]>`
        delete from sessions where id = ${id} and user_id = ${userId} and kind = 'oauth' returning id`;
    return rows.length > 0;
}
