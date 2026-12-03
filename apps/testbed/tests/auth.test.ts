// Username and password auth: the /auth/* routes, sessions, (authed) procedures, and the browser side.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAttemptLimiter, deleteExpiredSessions } from "@numsgil/framework/server";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { cookieOf, joinSessionInView, logInView, newUsername, signUp, TEST_PASSWORD } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
const views: Bun.WebView[] = [];

beforeAll(async () => {
    database = await createTestDatabase();
    // This file signs up more users than the default limit allows per IP; the limit
    // itself is tested on a server of its own, at the end.
    server = startServer({ port: 0, db: database.db, limiter: createAttemptLimiter({ max: 1000 }) });
});

afterAll(async () => {
    for (const view of views) {
        view.close();
    }
    await server.stop(true);
    await database.drop();
});

const url = (path: string) => new URL(path, server.url);

function post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(url(path), { method: "POST", headers, body: JSON.stringify(body) });
}

/** What GET /api/auth/me answers with this Cookie header. */
async function me(cookie?: string): Promise<unknown> {
    return (await fetch(url("/api/auth/me"), { headers: cookie ? { Cookie: cookie } : {} })).json();
}

async function waitFor(view: Bun.WebView, script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

test("signup logs in with an HttpOnly, SameSite=Lax session cookie", async () => {
    const username = newUsername();
    const response = await post("/auth/signup", { username, password: TEST_PASSWORD });
    expect(response.status).toBe(200);
    const { user } = await response.json();
    expect(user.username).toBe(username);

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^session=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toMatch(/SameSite=Lax/i);
    // Not Secure outside production, so it works on http://localhost.
    expect(setCookie).not.toContain("Secure");

    expect(await me(cookieOf(response))).toEqual(user);
    expect(await me()).toBeNull();
});

test("the database keeps only hashes: argon2id for passwords, SHA-256 for session tokens", async () => {
    const user = await signUp(server.url);
    const token = user.cookie.slice("session=".length);
    const [row] = await database.db<{ hash: string; sessionId: string }[]>`
        select p.hash, s.id as "sessionId"
        from users u join passwords p on p.user_id = u.id join sessions s on s.user_id = u.id
        where u.username = ${user.username}`;
    expect(row?.hash.startsWith("$argon2id$")).toBe(true);
    expect(row?.hash).not.toContain(TEST_PASSWORD);
    expect(row?.sessionId).toBe(new Bun.CryptoHasher("sha256").update(token).digest("hex"));
});

test("deleteExpiredSessions deletes expired sessions of every user and keeps live ones", async () => {
    const [gone, kept] = [await signUp(server.url), await signUp(server.url)];
    await database.db`
        update sessions set expires_at = now() - interval '1 minute'
        where user_id = (select id from users where username = ${gone.username})`;
    const sessionsOf = async (username: string) =>
        (
            await database.db<{ n: number }[]>`
                select count(*)::int as n from sessions s join users u on u.id = s.user_id
                where u.username = ${username}`
        )[0]?.n;

    expect(await deleteExpiredSessions(database.db)).toBeGreaterThanOrEqual(1);
    expect(await sessionsOf(gone.username)).toBe(0);
    expect(await sessionsOf(kept.username)).toBe(1);
    expect(await me(kept.cookie)).toMatchObject({ username: kept.username });
});

test("signup checks the username and password, and refuses a taken username whatever its case", async () => {
    const bad = await post("/auth/signup", { username: "a b", password: "short" });
    expect(bad.status).toBe(400);
    const { error } = await bad.json();
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.issues.map((issue: { path: string[] }) => issue.path[0])).toEqual(["username", "password"]);

    const { username } = await signUp(server.url);
    const taken = await post("/auth/signup", { username: username.toUpperCase(), password: TEST_PASSWORD });
    expect(taken.status).toBe(409);
    expect((await taken.json()).error.code).toBe("CONFLICT");
});

test("a wrong password and an unknown user get the same answer", async () => {
    const { username } = await signUp(server.url);
    const wrongPassword = await post("/auth/login", { username, password: "not the password" });
    const unknownUser = await post("/auth/login", { username: newUsername(), password: TEST_PASSWORD });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownUser.json());
});

test("login starts a new session, and ends the one the request came with", async () => {
    const user = await signUp(server.url);
    const login = await post("/auth/login", { username: user.username.toUpperCase(), password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    const fresh = cookieOf(login);
    expect(fresh).not.toBe(user.cookie);
    expect(await me(fresh)).toMatchObject({ username: user.username });

    // Logging in again while sending the fresh cookie replaces that session.
    const again = await post("/auth/login", { username: user.username, password: TEST_PASSWORD }, { Cookie: fresh });
    expect(await me(fresh)).toBeNull();
    expect(await me(cookieOf(again))).toMatchObject({ username: user.username });
    // The signup session (another "device") is untouched.
    expect(await me(user.cookie)).toMatchObject({ username: user.username });
});

test("(authed) procedures refuse calls without a session, and accept them with one", async () => {
    const anonymous = await post("/api/todos/add", { title: "nope" });
    expect(anonymous.status).toBe(401);
    expect((await anonymous.json()).error.code).toBe("UNAUTHORIZED");

    const user = await signUp(server.url);
    const allowed = await post("/api/todos/add", { title: `authed ${crypto.randomUUID()}` }, { Cookie: user.cookie });
    expect(allowed.status).toBe(200);
});

test("logout ends the session and clears the cookie", async () => {
    const user = await signUp(server.url);
    const logout = await post("/auth/logout", {}, { Cookie: user.cookie });
    expect(logout.status).toBe(200);
    expect(logout.headers.get("set-cookie") ?? "").toMatch(/^session=;/);
    expect(await me(user.cookie)).toBeNull();
});

test("changing the password checks the current one and ends the user's other sessions", async () => {
    const user = await signUp(server.url);
    const other = cookieOf(await post("/auth/login", { username: user.username, password: TEST_PASSWORD }));
    const newPassword = "a whole new passphrase";

    const wrong = await post("/auth/password", { current: "nope", password: newPassword }, { Cookie: user.cookie });
    expect(wrong.status).toBe(401);
    const tooShort = await post(
        "/auth/password",
        { current: TEST_PASSWORD, password: "short" },
        { Cookie: user.cookie },
    );
    expect(tooShort.status).toBe(400);

    const changed = await post(
        "/auth/password",
        { current: TEST_PASSWORD, password: newPassword },
        { Cookie: user.cookie },
    );
    expect(changed.status).toBe(200);
    expect(await me(user.cookie)).toMatchObject({ username: user.username });
    expect(await me(other)).toBeNull();

    expect((await post("/auth/login", { username: user.username, password: TEST_PASSWORD })).status).toBe(401);
    expect((await post("/auth/login", { username: user.username, password: newPassword })).status).toBe(200);
});

test("pages on other origins cannot log in", async () => {
    const { username } = await signUp(server.url);
    const response = await post(
        "/auth/login",
        { username, password: TEST_PASSWORD },
        { Origin: "https://evil.example" },
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
});

test("signing up through the login page logs the browser in, over the WebSocket too", async () => {
    const view = new Bun.WebView();
    views.push(view);
    await view.navigate(url("/login").href);
    await waitFor(view, "!!document.querySelector('#login-username')");
    const username = newUsername();
    await view.click("#login-username");
    await view.type(username);
    await view.click("#login-password");
    await view.type(TEST_PASSWORD);
    await view.click("#signup-submit");

    await waitFor(
        view,
        `location.pathname === '/todos' && document.querySelector('#whoami')?.textContent === ${JSON.stringify(username)}`,
    );
    // Adding a todo is an (authed) call over the reconnected WebSocket.
    const title = `from the browser ${crypto.randomUUID().slice(0, 6)}`;
    await waitFor(view, "!!document.querySelector('#todo-title')");
    await view.click("#todo-title");
    await view.type(title);
    await view.click("#todo-add");
    await waitFor(
        view,
        `[...document.querySelectorAll('#todos li')].some((li) => li.textContent === ${JSON.stringify(title)})`,
    );
});

test("logging out in one tab logs out the other tabs of that session", async () => {
    const user = await signUp(server.url);
    const [tabA, tabB] = [new Bun.WebView(), new Bun.WebView()];
    views.push(tabA, tabB);
    await logInView(tabA, server.url, user, "/todos");
    await joinSessionInView(tabB, server.url, user, "/todos");
    const loggedIn = `document.querySelector('#whoami')?.textContent === ${JSON.stringify(user.username)}`;
    await waitFor(tabA, loggedIn);
    await waitFor(tabB, loggedIn);

    await tabA.click("#logout");
    // Tab B's socket is closed by the server, reconnects without the session, and its
    // live queries refetch: the page shows it is logged out without a reload.
    await waitFor(tabB, "!document.querySelector('#whoami') && !!document.querySelector('#todos-login-hint')");
    await waitFor(tabA, "!document.querySelector('#whoami')");
});

test("with the default limits, the 11th failed login and the 11th signup from an IP are refused", async () => {
    const limited = startServer({ port: 0, db: database.db });
    const at = (path: string, body: unknown) =>
        fetch(new URL(path, limited.url), { method: "POST", body: JSON.stringify(body) });
    try {
        const { username } = await signUp(limited.url);
        for (let attempt = 1; attempt <= 10; attempt++) {
            expect((await at("/auth/login", { username, password: "wrong password" })).status).toBe(401);
        }
        // Refused before the password is even checked, so the right one does not help.
        const right = await at("/auth/login", { username, password: TEST_PASSWORD });
        expect(right.status).toBe(429);
        expect((await right.json()).error.code).toBe("TOO_MANY_REQUESTS");

        // One signup happened above; nine more are allowed.
        for (let signup = 2; signup <= 10; signup++) {
            await signUp(limited.url);
        }
        expect((await at("/auth/signup", { username: newUsername(), password: TEST_PASSWORD })).status).toBe(429);
    } finally {
        await limited.stop(true);
    }
});
