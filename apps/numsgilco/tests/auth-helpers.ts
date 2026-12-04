// Logging in from tests: through a fake Discord, a fresh user per call, over HTTP or in a
// Bun.WebView.
import { newDiscordAccount, startFakeDiscord } from "@numsgil/framework/testing";

/**
 * One fake Discord for every test file (modules are shared within a `bun test` run): pass
 * `fakeDiscord.login` as `startServer`'s `discord`.
 */
export const fakeDiscord = startFakeDiscord();

export interface TestUser {
    username: string;
    /** The Discord account it logs in with. */
    discordId: string;
    /** The session cookie as a Cookie header ("session=..."). */
    cookie: string;
}

/** The "name=value" part of a response's first Set-Cookie header. */
export function cookieOf(response: Response): string {
    return response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
}

/** Signs a new user up: the first Discord login of a new account. */
export async function signUp(base: URL | string): Promise<TestUser> {
    const { cookie, account } = await fakeDiscord.logIn(base, newDiscordAccount());
    return { username: account.username, discordId: account.id, cookie };
}

/**
 * Logs a page in as `user`, then opens `path`. It logs out first: WebViews of one test
 * process can share cookies, and a script cannot overwrite the HttpOnly cookie a previous
 * login left, but the server's logout answer deletes it.
 */
export async function logInView(view: Bun.WebView, base: URL | string, user: TestUser, path: string): Promise<void> {
    await view.navigate(new URL("/", base).href);
    await view.evaluate("fetch('/auth/logout', { method: 'POST', body: '{}' }).then((response) => response.status)");
    await view.evaluate(`(document.cookie = ${JSON.stringify(`${user.cookie}; path=/`)}, true)`);
    await view.navigate(new URL(path, base).href);
}

/** Calls a procedure over HTTP as `user` (or a visitor). */
export function call(base: URL | string, user: TestUser | null, key: string, input?: unknown): Promise<Response> {
    return fetch(new URL(`/api/${key.replaceAll(".", "/")}`, base), {
        method: "POST",
        headers: user ? { Cookie: user.cookie } : {},
        body: input === undefined ? "" : JSON.stringify(input),
    });
}
