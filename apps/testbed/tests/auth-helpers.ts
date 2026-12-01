// Logging in from tests: a fresh user per call, over HTTP or in a Bun.WebView.

export const TEST_PASSWORD = "correct horse battery staple";

export interface TestUser {
    username: string;
    password: string;
    /** The session cookie as a Cookie header ("session=..."). */
    cookie: string;
}

/** A unique, valid username. */
export const newUsername = () => `user_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

/** The "name=value" part of a Set-Cookie header. */
export function cookieOf(response: Response): string {
    return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

/** Signs a new user up through POST /auth/signup. */
export async function signUp(base: URL | string, username = newUsername()): Promise<TestUser> {
    const response = await fetch(new URL("/auth/signup", base), {
        method: "POST",
        body: JSON.stringify({ username, password: TEST_PASSWORD }),
    });
    if (!response.ok) {
        throw new Error(`Signup failed: ${response.status} ${await response.text()}`);
    }
    return { username, password: TEST_PASSWORD, cookie: cookieOf(response) };
}

/**
 * Logs a page in as `user`, in `user`'s own session, then opens `path`. It logs out first:
 * WebViews of one test process can share cookies, and a script cannot overwrite the
 * HttpOnly cookie a previous login left, but the server's logout answer deletes it. The
 * cookie set from the script is not HttpOnly; the server only reads its value.
 */
export async function logInView(view: Bun.WebView, base: URL | string, user: TestUser, path: string): Promise<void> {
    await view.navigate(new URL("/", base).href);
    await view.evaluate("fetch('/auth/logout', { method: 'POST', body: '{}' }).then((response) => response.status)");
    await joinSessionInView(view, base, user, path);
}

/**
 * Gives a page `user`'s session cookie without logging out first, then opens `path`:
 * for a second tab that must share the session of one logInView() just set up (a
 * logout there would end that very session, since WebViews can share cookies).
 */
export async function joinSessionInView(
    view: Bun.WebView,
    base: URL | string,
    user: TestUser,
    path: string,
): Promise<void> {
    await view.navigate(new URL("/", base).href);
    await view.evaluate(`(document.cookie = ${JSON.stringify(`${user.cookie}; path=/`)}, true)`);
    await view.navigate(new URL(path, base).href);
}
