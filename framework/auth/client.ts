// Browser side of the account routes (framework/auth/routes.ts).
import { RpcError, type RpcErrorPayload } from "@/framework/rpc/errors.ts";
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
    async function post(path: string, body: unknown): Promise<unknown> {
        const response = await fetch(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const answer: unknown = await response.json().catch(() => null);
        if (!response.ok) {
            throw isErrorPayload(answer)
                ? RpcError.fromPayload(answer.error)
                : new RpcError("INTERNAL", `${path} answered ${response.status}`);
        }
        return answer;
    }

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
