// Logging in through Discord: the app is a confidential OAuth client of Discord's
// (authorization code, PKCE S256, state), and each Discord account is one user.
import type { SQL } from "bun";
import { publicOrigin } from "../../rpc/origin.ts";
import { pkceChallenge, randomToken } from "../oauth/protocol.ts";
import { startBrowserSession } from "../sessions.ts";

/** Where Discord's OAuth lives. Tests point these at a fake (`startFakeDiscord`). */
export interface DiscordEndpoints {
    authorize: string;
    token: string;
    /** GET, with the access token: the account's `{ id, username }`. */
    user: string;
}

export const DISCORD_ENDPOINTS: DiscordEndpoints = {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/v10/oauth2/token",
    user: "https://discord.com/api/v10/users/@me",
};

export interface DiscordLoginOptions {
    db: SQL;
    /** The application's, from Discord's developer portal (its OAuth2 page). */
    clientId: string;
    clientSecret: string;
    /**
     * Discord user ids made admins when they log in. A listed account is promoted at every
     * login, so removing an id does not demote anyone: `bun run set-role` does.
     */
    admins?: readonly string[];
    /**
     * The app's origin, for the redirect URI (`<origin>/auth/discord/callback`, which must be
     * one of the application's Redirects in the portal, exactly). Default: PUBLIC_ORIGIN,
     * else the request's own, which is wrong behind a proxy that terminates HTTPS.
     */
    origin?: string;
    /** Where a failed login lands, with `?error=denied|expired|failed`. Default: "/login". */
    loginPage?: string;
    /** Mark the cookies `Secure` (HTTPS only). Default: in production. */
    secureCookies?: boolean;
    /** As for `createAuthRoutes`: called with the session a login replaced. */
    onSessionEnded?: (sessionId: string) => void;
    /** Default: Discord's own. */
    endpoints?: DiscordEndpoints;
}

/** The cookie that carries a login's state and PKCE verifier from the start to the callback. */
const LOGIN_COOKIE = "discord_login";
const LOGIN_PATH = "/auth/discord";
/** How long a login may take on Discord's side. */
const LOGIN_SECONDS = 600;

interface PendingLogin {
    state: string;
    verifier: string;
    next: string;
}

/** A same-site path to go to after the login: "/..." but not "//host" or "/\host". */
function safeNext(value: string | null): string {
    return value !== null && /^\/(?![/\\])/.test(value) ? value : "/";
}

function readPending(value: string | null): PendingLogin | null {
    if (value === null) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString());
        if (
            typeof parsed === "object" &&
            parsed !== null &&
            "state" in parsed &&
            "verifier" in parsed &&
            "next" in parsed &&
            typeof parsed.state === "string" &&
            typeof parsed.verifier === "string" &&
            typeof parsed.next === "string"
        ) {
            return { state: parsed.state, verifier: parsed.verifier, next: safeNext(parsed.next) };
        }
    } catch {
        // A cookie we did not write: no login pending.
    }
    return null;
}

/** Why a login failed, as the login page gets it. */
type LoginError = "denied" | "expired" | "failed";

class DiscordLoginError extends Error {
    constructor(
        readonly reason: LoginError,
        message: string,
    ) {
        super(message);
        this.name = "DiscordLoginError";
    }
}

interface DiscordAccount {
    id: string;
    username: string;
}

/** A user for the Discord account: the one it is linked to, or a new one. */
async function userFor(db: SQL, account: DiscordAccount, admin: boolean): Promise<number> {
    return db.begin(async (tx) => {
        const [linked] = await tx<{ userId: number }[]>`
            select user_id as "userId" from discord_accounts where discord_id = ${account.id}`;
        let userId = linked?.userId;
        if (userId === undefined) {
            // Discord's username when free here, else with a number: "name-2", "name-3"...
            // The unique index is on lower(username), which `on conflict do nothing` respects.
            for (let n = 1; userId === undefined; n += 1) {
                const username =
                    n === 1 ? account.username : n <= 50 ? `${account.username}-${n}` : `discord-${account.id}`;
                const [created] = await tx<{ id: number }[]>`
                    insert into users (username) values (${username}) on conflict do nothing returning id`;
                userId = created?.id;
            }
            await tx`insert into discord_accounts (discord_id, user_id) values (${account.id}, ${userId})`;
        }
        if (admin) {
            await tx`update users set role = 'admin' where id = ${userId} and role <> 'admin'`;
        }
        return userId;
    });
}

function accountOf(value: unknown): DiscordAccount {
    if (typeof value === "object" && value !== null && "id" in value && typeof value.id === "string") {
        const username =
            "username" in value && typeof value.username === "string" && value.username !== ""
                ? value.username
                : `discord-${value.id}`;
        return { id: value.id, username };
    }
    throw new DiscordLoginError("failed", "Discord's user answer has no id");
}

/**
 * Logging in through Discord, as two routes to spread into `Bun.serve`'s routes:
 * - `GET /auth/discord?next=/path` sends the browser to Discord, with a short-lived
 *   cookie holding the login's state and PKCE verifier. Link to it (`loginWithDiscord`
 *   in `/auth/client`); it is a page navigation, not a fetch.
 * - `GET /auth/discord/callback` is where Discord sends it back. The code is exchanged
 *   (with the client secret), the account read (`identify` scope: id and username, no
 *   email), and the browser logged in like `/auth/login` would, then sent to `next`.
 *
 * The first login of a Discord account creates its user, named after the Discord username
 * (with "-2"... when taken); later logins find it by Discord's id, so a renamed Discord
 * account stays the same user. Anyone with a Discord account can sign up. A failed login
 * lands on `loginPage?error=denied` (refused on Discord), `expired` (no pending login in
 * this browser, or another's state) or `failed` (Discord answered something unexpected;
 * logged). Logout stays `POST /auth/logout`, from `createAuthRoutes`.
 */
export function createDiscordLogin(
    options: DiscordLoginOptions,
): Record<string, { GET: (request: Bun.BunRequest) => Promise<Response> }> {
    const { db } = options;
    const endpoints = options.endpoints ?? DISCORD_ENDPOINTS;
    const secure = options.secureCookies ?? process.env.NODE_ENV === "production";
    const loginPage = options.loginPage ?? "/login";
    const admins = new Set(options.admins ?? []);

    const origin = options.origin ?? publicOrigin();
    const redirectUri = (request: Request) => new URL(`${LOGIN_PATH}/callback`, origin ?? request.url).href;

    function redirect(location: string): Response {
        return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
    }

    async function exchange(code: string, verifier: string, request: Request): Promise<string> {
        const response = await fetch(endpoints.token, {
            method: "POST",
            headers: {
                Authorization: `Basic ${btoa(`${options.clientId}:${options.clientSecret}`)}`,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
                grant_type: "authorization_code",
                code,
                redirect_uri: redirectUri(request),
                code_verifier: verifier,
            }),
            signal: AbortSignal.timeout(10_000),
        });
        const answer: unknown = await response.json().catch(() => null);
        if (
            !response.ok ||
            typeof answer !== "object" ||
            answer === null ||
            !("access_token" in answer) ||
            typeof answer.access_token !== "string"
        ) {
            throw new DiscordLoginError(
                "failed",
                `Discord's token endpoint answered ${response.status}: ${JSON.stringify(answer)}`,
            );
        }
        return answer.access_token;
    }

    async function account(accessToken: string): Promise<DiscordAccount> {
        const response = await fetch(endpoints.user, {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
            throw new DiscordLoginError("failed", `Discord's user endpoint answered ${response.status}`);
        }
        return accountOf(await response.json());
    }

    return {
        [LOGIN_PATH]: {
            GET: async (request) => {
                const pending: PendingLogin = {
                    state: randomToken(),
                    verifier: randomToken(),
                    next: safeNext(new URL(request.url).searchParams.get("next")),
                };
                request.cookies.set({
                    name: LOGIN_COOKIE,
                    value: Buffer.from(JSON.stringify(pending)).toString("base64url"),
                    path: LOGIN_PATH,
                    httpOnly: true,
                    // Lax: sent on Discord's redirect back, a top-level GET from another site.
                    sameSite: "lax",
                    secure,
                    maxAge: LOGIN_SECONDS,
                });
                const url = new URL(endpoints.authorize);
                url.search = new URLSearchParams({
                    response_type: "code",
                    client_id: options.clientId,
                    scope: "identify",
                    redirect_uri: redirectUri(request),
                    state: pending.state,
                    code_challenge: pkceChallenge(pending.verifier),
                    code_challenge_method: "S256",
                    // An account that authorized the app before goes straight back.
                    prompt: "none",
                }).toString();
                return redirect(url.href);
            },
        },

        [`${LOGIN_PATH}/callback`]: {
            GET: async (request) => {
                const params = new URL(request.url).searchParams;
                const pending = readPending(request.cookies.get(LOGIN_COOKIE));
                request.cookies.delete({ name: LOGIN_COOKIE, path: LOGIN_PATH });
                const failed = (reason: LoginError) => redirect(`${loginPage}?error=${reason}`);
                try {
                    // The state ties the answer to this browser's own login: without it, anyone
                    // could log a victim into the attacker's account with a code of their own.
                    if (pending === null || params.get("state") !== pending.state) {
                        throw new DiscordLoginError("expired", "No pending login matches this state");
                    }
                    const error = params.get("error");
                    if (error !== null) {
                        throw new DiscordLoginError(
                            error === "access_denied" ? "denied" : "failed",
                            `Discord answered ${error}: ${params.get("error_description") ?? ""}`,
                        );
                    }
                    const code = params.get("code");
                    if (code === null) {
                        throw new DiscordLoginError("failed", "Discord's answer has no code");
                    }
                    const discordAccount = await account(await exchange(code, pending.verifier, request));
                    const userId = await userFor(db, discordAccount, admins.has(discordAccount.id));
                    await startBrowserSession(db, request, userId, {
                        secure,
                        onSessionEnded: options.onSessionEnded,
                    });
                    return redirect(pending.next);
                } catch (error) {
                    if (error instanceof DiscordLoginError) {
                        if (error.reason === "failed") {
                            console.error("Discord login failed:", error.message);
                        }
                        return failed(error.reason);
                    }
                    console.error("Discord login failed:", error);
                    return failed("failed");
                }
            },
        },
    };
}
