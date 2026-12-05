// Logging in through Discord (a fake one, from the framework's testing entry): accounts,
// usernames, the admin, refusals, and the login page in a browser.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
    createTestDatabase,
    newDiscordAccount,
    type FakeDiscordAccount,
    type TestDatabase,
} from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, cookieOf, fakeDiscord } from "./auth-helpers.ts";

const admin = newDiscordAccount();

let database: TestDatabase;
let server: ReturnType<typeof startServer>;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: { ...fakeDiscord.login, admins: [admin.id] } });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

interface Me {
    id: number;
    username: string;
    role: string;
}

async function me(cookie: string): Promise<Me | null> {
    const response = await call(server.url, { username: "", discordId: "", cookie }, "auth.me");
    return (await response.json()) as Me | null;
}

/** Starts a login and follows it to the callback, as `account` (or a refusal); resolves with the last answer. */
async function callback(account: FakeDiscordAccount | "deny", next = "") {
    const start = await fetch(new URL(`/auth/discord${next}`, server.url), { redirect: "manual" });
    const loginCookie = cookieOf(start);
    const previous = fakeDiscord.account;
    fakeDiscord.account = account;
    try {
        const back = await fetch(start.headers.get("location") ?? "", { redirect: "manual" });
        return await fetch(back.headers.get("location") ?? "", {
            redirect: "manual",
            headers: { Cookie: loginCookie },
        });
    } finally {
        fakeDiscord.account = previous;
    }
}

test("the first login creates the user, later ones find it, even renamed on Discord", async () => {
    const account = newDiscordAccount();
    const first = await fakeDiscord.logIn(server.url, account);
    const user = await me(first.cookie);
    expect(user).toMatchObject({ username: account.username, role: "user" });

    const again = await fakeDiscord.logIn(server.url, { ...account, username: `${account.username}_renamed` });
    expect(again.cookie).not.toBe(first.cookie);
    expect(await me(again.cookie)).toEqual(user);
    // Both sessions live: a login elsewhere does not log out the first browser.
    expect(await me(first.cookie)).toEqual(user);
});

test("a taken username gets a number", async () => {
    const first = newDiscordAccount();
    await fakeDiscord.logIn(server.url, first);
    const second = await fakeDiscord.logIn(server.url, {
        id: newDiscordAccount().id,
        username: first.username.toUpperCase(),
    });
    const third = await fakeDiscord.logIn(server.url, { id: newDiscordAccount().id, username: first.username });
    expect((await me(second.cookie))?.username).toBe(`${first.username.toUpperCase()}-2`);
    expect((await me(third.cookie))?.username).toBe(`${first.username}-3`);
});

test("the admin's Discord account is made admin when it logs in", async () => {
    const { cookie } = await fakeDiscord.logIn(server.url, admin);
    expect((await me(cookie))?.role).toBe("admin");
});

test("the login lands on `next` when it is a path here", async () => {
    const done = await callback(newDiscordAccount(), `?next=${encodeURIComponent("/spaces?x=1")}`);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/spaces?x=1");
    for (const next of ["//evil.example", "https://evil.example/", "/\\evil.example"]) {
        const elsewhere = await callback(newDiscordAccount(), `?next=${encodeURIComponent(next)}`);
        expect(elsewhere.headers.get("location")).toBe("/");
    }
});

test("refused on Discord, or a callback this browser did not start: back to the login page, no session", async () => {
    const denied = await callback("deny");
    expect(denied.headers.get("location")).toBe("/login?error=denied");
    expect(denied.headers.getSetCookie().some((cookie) => cookie.startsWith("session="))).toBe(false);

    // Another browser's callback (no login cookie here): its code is worthless here.
    const start = await fetch(new URL("/auth/discord", server.url), { redirect: "manual" });
    const back = await fetch(start.headers.get("location") ?? "", { redirect: "manual" });
    const stolen = await fetch(back.headers.get("location") ?? "", { redirect: "manual" });
    expect(stolen.headers.get("location")).toBe("/login?error=expired");
    expect(stolen.headers.getSetCookie().some((cookie) => cookie.startsWith("session="))).toBe(false);
});

test("there is no password login", async () => {
    for (const path of ["/auth/signup", "/auth/login", "/auth/password"]) {
        const response = await fetch(new URL(path, server.url), {
            method: "POST",
            body: JSON.stringify({ username: "someone", password: "correct horse battery staple" }),
        });
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(response.headers.get("content-type") ?? "").not.toContain("application/json");
    }
});

test("the login page, in a browser: Discord, then back logged in; a refusal says so", async () => {
    const view = new Bun.WebView();
    const previous = fakeDiscord.account;
    try {
        const account = newDiscordAccount();
        fakeDiscord.account = account;
        await view.navigate(new URL("/login", server.url).href);
        await waitFor(view, "!!document.querySelector('#login-discord')");
        await view.click("#login-discord");
        await waitFor(view, `document.querySelector('#whoami')?.textContent === ${JSON.stringify(account.username)}`);
        expect(await view.evaluate("location.pathname")).toBe("/");

        await view.evaluate("(document.querySelector('#logout').click(), true)");
        await waitFor(view, "!document.querySelector('#whoami')");
        // A visitor: a login icon, no scope to switch, and Pathfinder in the sidebar, never Spaces.
        await waitFor(
            view,
            `!!document.querySelector('#login-link') && !document.querySelector('#scope-button') && [...document.querySelectorAll('#app-sidebar a')].map((a) => a.textContent).join() === "Spells,Feats,Spellbooks"`,
        );
        expect(await view.evaluate("document.querySelector('#app-sidebar').textContent.includes('Spaces')")).toBe(
            false,
        );
        fakeDiscord.account = "deny";
        await view.navigate(new URL("/login", server.url).href);
        await waitFor(view, "!!document.querySelector('#login-discord')");
        await view.click("#login-discord");
        await waitFor(view, "!!document.querySelector('#login-error')");
        expect(await view.evaluate("location.pathname")).toBe("/login");
    } finally {
        fakeDiscord.account = previous;
        view.close();
    }
}, 30_000);

async function waitFor(view: Bun.WebView, script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}; at ${await view.evaluate("location.href")}`);
}
