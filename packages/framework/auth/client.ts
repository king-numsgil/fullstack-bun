// Browser side of the account routes (routes.ts).
import { RpcError, type RpcErrorPayload } from "../rpc/errors.ts";
import { isRole } from "./roles.ts";
import type { SessionUser } from "./sessions.ts";

export type { Role } from "./roles.ts";
export type { SessionUser } from "./sessions.ts";

export interface AuthClient {
    /** Creates the account and logs in. Rejects with CONFLICT if the username is taken. */
    signup(username: string, password: string): Promise<SessionUser>;
    /** Rejects with UNAUTHORIZED on wrong credentials, TOO_MANY_REQUESTS after too many. */
    login(username: string, password: string): Promise<SessionUser>;
    logout(): Promise<void>;
    /** Logs out every other session of the user. */
    changePassword(current: string, password: string): Promise<void>;
}

function isErrorPayload(value: unknown): value is { error: RpcErrorPayload } {
    return (
        typeof value === "object" &&
        value !== null &&
        "error" in value &&
        typeof value.error === "object" &&
        value.error !== null &&
        "code" in value.error &&
        "message" in value.error
    );
}

function userOf(value: unknown): SessionUser {
    if (
        typeof value === "object" &&
        value !== null &&
        "user" in value &&
        typeof value.user === "object" &&
        value.user !== null &&
        "id" in value.user &&
        "username" in value.user &&
        "role" in value.user &&
        typeof value.user.id === "number" &&
        typeof value.user.username === "string" &&
        isRole(value.user.role)
    ) {
        return { id: value.user.id, username: value.user.username, role: value.user.role };
    }
    throw new RpcError("INTERNAL", "Unexpected answer from the server");
}

/** A JSON request to one of the framework's routes; rejects with the RpcError it answered. */
async function call(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(
        path,
        body === undefined
            ? {}
            : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    );
    const answer: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        throw isErrorPayload(answer)
            ? RpcError.fromPayload(answer.error)
            : new RpcError("INTERNAL", `${path} answered ${response.status}`);
    }
    return answer;
}

const post = (path: string, body: unknown) => call(path, body);

/**
 * Logs in and out from the browser. The session lives in an HttpOnly cookie that page
 * scripts cannot read; after each change this reconnects the RPC WebSocket, so calls
 * from then on run as the new user and every live query refetches.
 *
 * @example
 * export const auth = createAuthClient(rpc);
 * await auth.login(username, password);
 */
export function createAuthClient(rpc: { reconnect(): void }): AuthClient {
    return {
        async signup(username, password) {
            const user = userOf(await post("/auth/signup", { username, password }));
            rpc.reconnect();
            return user;
        },
        async login(username, password) {
            const user = userOf(await post("/auth/login", { username, password }));
            rpc.reconnect();
            return user;
        },
        async logout() {
            await post("/auth/logout", {});
            rpc.reconnect();
        },
        async changePassword(current, password) {
            await post("/auth/password", { current, password });
        },
    };
}

/**
 * Logs in through Discord (`createDiscordLogin` on the server): the page leaves for
 * Discord and comes back logged in, at `next` (a path on this site; default "/"). A
 * failed login comes back to the login page with `?error=denied|expired|failed`.
 */
export function loginWithDiscord(next?: string): void {
    location.assign(next === undefined ? "/auth/discord" : `/auth/discord?next=${encodeURIComponent(next)}`);
}

/** What a client asks for, as the consent page shows it. */
export interface ConsentRequest {
    client: {
        /** The client_id: the URL of its metadata document. */
        id: string;
        /** That URL's host: the one thing about the client the server checked. Name the client by it. */
        host: string;
        /** The name the client gives itself: its own claim, show it as such. */
        name: string | null;
    };
    /** The scopes it gets, space-separated. */
    scope: string;
}

export interface OAuthConsent {
    /** The request the page was opened for (`?request=` in its URL); NOT_FOUND once expired or answered. */
    get(request: string): Promise<ConsentRequest>;
    /**
     * Answers it, and resolves with where to send the browser: back to the client, with a
     * code or a refusal. Allowing needs a login (UNAUTHORIZED without one); refusing does not.
     */
    answer(request: string, allow: boolean): Promise<string>;
}

function consentRequestOf(value: unknown): ConsentRequest {
    if (typeof value === "object" && value !== null && "client" in value && "scope" in value) {
        const { client, scope } = value;
        if (
            typeof client === "object" &&
            client !== null &&
            "id" in client &&
            "host" in client &&
            "name" in client &&
            typeof client.id === "string" &&
            typeof client.host === "string" &&
            (typeof client.name === "string" || client.name === null) &&
            typeof scope === "string"
        ) {
            return { client: { id: client.id, host: client.host, name: client.name }, scope };
        }
    }
    throw new RpcError("INTERNAL", "Unexpected answer from the server");
}

/**
 * For the app's consent page, where an OAuth client (Claude) asks to act as the user:
 * the server sends the browser there with `?request=<id>` (see `createOAuthServer`).
 *
 * @example
 * const consent = createOAuthConsent();
 * const id = new URLSearchParams(location.search).get("request") ?? "";
 * const asked = await consent.get(id); // show asked.client.host
 * location.assign(await consent.answer(id, true));
 */
export function createOAuthConsent(): OAuthConsent {
    return {
        async get(request) {
            return consentRequestOf(await call(`/oauth/request?id=${encodeURIComponent(request)}`));
        },
        async answer(request, allow) {
            const answer = await post("/oauth/answer", { request, allow });
            if (
                typeof answer === "object" &&
                answer !== null &&
                "redirect" in answer &&
                typeof answer.redirect === "string"
            ) {
                return answer.redirect;
            }
            throw new RpcError("INTERNAL", "Unexpected answer from the server");
        },
    };
}
