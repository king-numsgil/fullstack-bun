// Usernames and passwords: what is accepted, and how passwords are hashed.
import { RpcError, type RpcIssue } from "@/framework/rpc/errors.ts";

const USERNAME = /^[A-Za-z0-9_.-]{3,32}$/;
const PASSWORD_MIN = 8;
/** Long enough for any passphrase, short enough that hashing it costs nothing unusual. */
const PASSWORD_MAX = 256;

export interface Credentials {
    username: string;
    password: string;
}

function field(body: unknown, name: string): unknown {
    return typeof body === "object" && body !== null && name in body
        ? (body as Record<string, unknown>)[name]
        : undefined;
}

const goodPassword = (password: unknown): password is string =>
    typeof password === "string" && password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
const passwordIssue: RpcIssue = { path: ["password"], message: `${PASSWORD_MIN} to ${PASSWORD_MAX} characters` };

/**
 * Reads `{ username, password }` for a signup, enforcing the rules: 3 to 32 characters
 * from letters, digits, `_ . -` for the username; 8 to 256 characters of anything for
 * the password, with no other rule (current NIST advice: length helps, composition
 * rules do not). Throws INVALID_INPUT with an issue per bad field.
 */
export function newCredentials(body: unknown): Credentials {
    const username = field(body, "username");
    const password = field(body, "password");
    const issues: RpcIssue[] = [];
    if (typeof username !== "string" || !USERNAME.test(username)) {
        issues.push({
            path: ["username"],
            message: "3 to 32 characters: letters, digits, _ . or -",
        });
    }
    if (!goodPassword(password)) {
        issues.push(passwordIssue);
    }
    if (issues.length > 0 || typeof username !== "string" || typeof password !== "string") {
        throw new RpcError("INVALID_INPUT", "Invalid username or password", issues);
    }
    return { username, password };
}

/**
 * Reads `{ current, password }` for a password change: the current password (any
 * string), and the new one, under the same rules as at signup.
 */
export function passwordChange(body: unknown): { current: string; password: string } {
    const current = field(body, "current");
    const password = field(body, "password");
    if (typeof current !== "string" || current.length > PASSWORD_MAX) {
        throw new RpcError("INVALID_INPUT", "Expected the current password");
    }
    if (!goodPassword(password)) {
        throw new RpcError("INVALID_INPUT", "Invalid new password", [passwordIssue]);
    }
    return { current, password };
}

/**
 * Reads `{ username, password }` for a login. Only the shape and the maximum length are
 * checked: telling a caller that a username could not exist would only help them guess.
 */
export function loginCredentials(body: unknown): Credentials {
    const username = field(body, "username");
    const password = field(body, "password");
    if (
        typeof username !== "string" ||
        typeof password !== "string" ||
        username.length > 64 ||
        password.length > PASSWORD_MAX
    ) {
        throw new RpcError("INVALID_INPUT", "Expected a username and a password");
    }
    return { username, password };
}

/** argon2id with Bun's defaults (64 MiB, 2 passes). The result embeds its own salt and settings. */
export function hashPassword(password: string): Promise<string> {
    return Bun.password.hash(password, { algorithm: "argon2id" });
}

let dummyHash: Promise<string> | undefined;

/**
 * Checks a password against a stored hash. Without a hash (no such user), it checks
 * against a dummy one and fails, so an unknown username takes as long to refuse as a
 * wrong password: response times do not reveal which usernames exist.
 */
export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
    if (hash === undefined) {
        dummyHash ??= hashPassword(crypto.randomUUID());
        await Bun.password.verify(password, await dummyHash);
        return false;
    }
    return Bun.password.verify(password, hash);
}
