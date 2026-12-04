// A fake Discord for tests: the three endpoints `createDiscordLogin` calls, checking what
// Discord checks (client secret, redirect URI, PKCE), with any account a test names.
import { pkceMatches, randomToken } from "../oauth/protocol.ts";
import type { DiscordEndpoints } from "./login.ts";

export interface FakeDiscordAccount {
    /** Discord's user id: a snowflake, as text. */
    id: string;
    username: string;
}

export interface FakeDiscord {
    /** Pass to `createDiscordLogin` (spread): its client id, secret and endpoints. */
    readonly login: { clientId: string; clientSecret: string; endpoints: DiscordEndpoints };
    /**
     * Who logs in when the browser reaches the authorize page, or "deny" to refuse there. A
     * test that drives the login over HTTP names the account itself (`logIn`).
     */
    account: FakeDiscordAccount | "deny";
    /**
     * Logs in through the app at `base` as `account` (default: a new one), over HTTP: start,
     * authorize, callback. Resolves with the session cookie ("session=...") and the account.
     */
    logIn(base: URL | string, account?: FakeDiscordAccount): Promise<{ cookie: string; account: FakeDiscordAccount }>;
    stop(): Promise<void>;
}

/** A new account with a unique id and username. */
export function newDiscordAccount(): FakeDiscordAccount {
    const id = `${1_000_000_000_000_000n + BigInt(Math.floor(Math.random() * 1e15))}`;
    return { id, username: `user_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}` };
}

interface PendingCode {
    account: FakeDiscordAccount;
    challenge: string;
    redirectUri: string;
}

/** Starts a fake Discord on a free port, with its own client id and secret. */
export function startFakeDiscord(): FakeDiscord {
    const clientId = "1234567890";
    const clientSecret = randomToken();
    const codes = new Map<string, PendingCode>();
    const tokens = new Map<string, FakeDiscordAccount>();
    /** Accounts named by `logIn`, per state, so parallel logins do not mix. */
    const named = new Map<string, FakeDiscordAccount>();

    const fake: FakeDiscord = {
        login: {
            clientId,
            clientSecret,
            endpoints: { authorize: "", token: "", user: "" },
        },
        account: { id: "100000000000000001", username: "tester" },
        async logIn(base, account = newDiscordAccount()) {
            const start = await fetch(new URL("/auth/discord", base), { redirect: "manual" });
            const authorize = start.headers.get("location");
            const loginCookie = start.headers.getSetCookie().find((cookie) => cookie.startsWith("discord_login="));
            if (authorize === null || loginCookie === undefined) {
                throw new Error(`/auth/discord answered ${start.status} without a redirect and its cookie`);
            }
            const state = new URL(authorize).searchParams.get("state") ?? "";
            named.set(state, account);
            const back = await fetch(authorize, { redirect: "manual" });
            const callback = back.headers.get("location");
            if (callback === null) {
                throw new Error(`The fake authorize page answered ${back.status}: ${await back.text()}`);
            }
            const done = await fetch(callback, {
                redirect: "manual",
                headers: { Cookie: loginCookie.split(";")[0] ?? "" },
            });
            const session = done.headers.getSetCookie().find((cookie) => cookie.startsWith("session="));
            if (session === undefined) {
                throw new Error(`The login ended at ${done.headers.get("location")} without a session`);
            }
            return { cookie: session.split(";")[0] ?? "", account };
        },
        async stop() {
            await server.stop(true);
        },
    };

    const server = Bun.serve({
        port: 0,
        routes: {
            "/oauth2/authorize": (request) => {
                const params = new URL(request.url).searchParams;
                const redirectUri = params.get("redirect_uri");
                const challenge = params.get("code_challenge");
                const state = params.get("state");
                if (
                    params.get("client_id") !== clientId ||
                    params.get("response_type") !== "code" ||
                    params.get("scope") !== "identify" ||
                    params.get("code_challenge_method") !== "S256" ||
                    redirectUri === null ||
                    challenge === null ||
                    state === null
                ) {
                    return new Response("Bad authorize request", { status: 400 });
                }
                const back = new URL(redirectUri);
                back.searchParams.set("state", state);
                const account = named.get(state) ?? fake.account;
                named.delete(state);
                if (account === "deny") {
                    back.searchParams.set("error", "access_denied");
                    back.searchParams.set(
                        "error_description",
                        "The resource owner or authorization server denied the request",
                    );
                } else {
                    const code = randomToken();
                    codes.set(code, { account, challenge, redirectUri });
                    back.searchParams.set("code", code);
                }
                return Response.redirect(back.href, 302);
            },
            "/api/oauth2/token": {
                POST: async (request) => {
                    const form = new URLSearchParams(await request.text());
                    const code = form.get("code") ?? "";
                    const pending = codes.get(code);
                    codes.delete(code);
                    if (request.headers.get("authorization") !== `Basic ${btoa(`${clientId}:${clientSecret}`)}`) {
                        return Response.json({ error: "invalid_client" }, { status: 401 });
                    }
                    if (
                        form.get("grant_type") !== "authorization_code" ||
                        pending === undefined ||
                        form.get("redirect_uri") !== pending.redirectUri ||
                        !pkceMatches(form.get("code_verifier") ?? "", pending.challenge)
                    ) {
                        return Response.json({ error: "invalid_grant" }, { status: 400 });
                    }
                    const token = randomToken();
                    tokens.set(token, pending.account);
                    return Response.json({
                        access_token: token,
                        token_type: "Bearer",
                        expires_in: 604800,
                        scope: "identify",
                    });
                },
            },
            "/api/users/@me": (request) => {
                const account = tokens.get((request.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
                if (account === undefined) {
                    return Response.json({ message: "401: Unauthorized", code: 0 }, { status: 401 });
                }
                return Response.json({ ...account, global_name: null, discriminator: "0", avatar: null });
            },
        },
    });
    // A fake shared by a whole test run need not be stopped: it never keeps the process alive.
    server.unref();
    fake.login.endpoints = {
        authorize: new URL("/oauth2/authorize", server.url).href,
        token: new URL("/api/oauth2/token", server.url).href,
        user: new URL("/api/users/@me", server.url).href,
    };
    return fake;
}
