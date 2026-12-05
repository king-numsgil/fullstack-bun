// The OAuth 2.1 authorization server (createOAuthServer): discovery, sign-in through the
// consent page, tokens, refresh with rotation, revocation, and how grants end. The client is
// a fake with a metadata document served by `fetchClientMetadata`. A token is tried on /mcp
// with a bare tools/list; what the tools do with it is in mcp.test.ts.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAttemptLimiter, listGrants, revokeGrant } from "@numsgil/framework/server";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { logInView, signUp, TEST_PASSWORD, type TestUser } from "./auth-helpers.ts";

const CLIENT = "https://client.example/oauth/metadata.json";
const LOOPBACK = "http://localhost/callback";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
const views: Bun.WebView[] = [];

/** The fake client's document; its own callback is a page of the test server (for the browser test). */
const document = () => ({
    client_id: CLIENT,
    client_name: "Test Client",
    redirect_uris: [LOOPBACK, new URL("/callback", server.url).href],
    token_endpoint_auth_method: "none",
});

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({
        port: 0,
        db: database.db,
        limiter: createAttemptLimiter({ max: 1000 }),
        oauth: {
            fetchClientMetadata: async (clientId) => {
                if (clientId === CLIENT) {
                    return document();
                }
                if (clientId === "https://client.example/lies.json") {
                    return { ...document(), client_id: CLIENT };
                }
                throw new Error("not found");
            },
        },
    });
});

afterAll(async () => {
    for (const view of views) {
        view.close();
    }
    await server.stop(true);
    await database.drop();
});

const url = (path: string) => new URL(path, server.url);
const origin = () => url("/").origin;
const resource = () => `${origin()}/mcp`;

/** A PKCE pair: a verifier and its S256 challenge. */
function pkce(): { verifier: string; challenge: string } {
    const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    return { verifier, challenge: new Bun.CryptoHasher("sha256").update(verifier).digest("base64url") };
}

/** GET /oauth/authorize with sensible parameters, `changes` applied (null removes one). */
function authorize(changes: Record<string, string | null> = {}, challenge = pkce().challenge): Promise<Response> {
    const params: Record<string, string | null> = {
        response_type: "code",
        client_id: CLIENT,
        redirect_uri: "http://localhost:51234/callback",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "the-state",
        scope: "mcp offline_access",
        resource: resource(),
        ...changes,
    };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== null) {
            query.set(key, value);
        }
    }
    return fetch(url(`/oauth/authorize?${query}`), { redirect: "manual" });
}

/** The consent request id /oauth/authorize sent the browser to. */
function requestIdOf(response: Response): string {
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith("/oauth/consent?request=")).toBe(true);
    return new URL(location, server.url).searchParams.get("request") ?? "";
}

function answer(request: string, allow: boolean, cookie?: string, headers: Record<string, string> = {}) {
    return fetch(url("/oauth/answer"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: JSON.stringify({ request, allow }),
    });
}

function token(fields: Record<string, string>): Promise<Response> {
    return fetch(url("/oauth/token"), { method: "POST", body: new URLSearchParams(fields) });
}

interface Tokens {
    access_token: string;
    refresh_token: string;
    token_type: string;
    expires_in: number;
    scope: string;
}

/** The whole sign-in, as Claude does it: authorize, consent, token. */
async function signIn(user: TestUser): Promise<Tokens> {
    const { verifier, challenge } = pkce();
    const id = requestIdOf(await authorize({}, challenge));
    const { redirect } = await (await answer(id, true, user.cookie)).json();
    const code = new URL(redirect).searchParams.get("code") ?? "";
    const response = await token({
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: "http://localhost:51234/callback",
        client_id: CLIENT,
        resource: resource(),
    });
    expect(response.status).toBe(200);
    return response.json();
}

/** What /mcp answers to a tools/list with this access token: 200 when the token works. */
function callResource(accessToken: string): Promise<Response> {
    return fetch(url("/mcp"), {
        method: "POST",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
}

function refresh(refreshToken: string, clientId = CLIENT): Promise<Response> {
    return token({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
        resource: resource(),
    });
}

test("the framework's migrations run before the app's", async () => {
    const rows = await database.db<{ name: string }[]>`select name from _migrations order by applied_at, name`;
    const names = rows.map((row) => row.name);
    expect(names.slice(0, 3)).toEqual([
        "framework/0001_auth.sql",
        "framework/0002_oauth.sql",
        "framework/0003_discord.sql",
    ]);
    expect(names).toContain("0001_create_todos.sql");
});

test("discovery documents name the issuer, the resource and what is supported", async () => {
    for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
        expect(await (await fetch(url(path))).json()).toEqual({
            resource: resource(),
            authorization_servers: [origin()],
            scopes_supported: ["mcp"],
            bearer_methods_supported: ["header"],
        });
    }
    for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"]) {
        const metadata = await (await fetch(url(path))).json();
        expect(metadata.issuer).toBe(origin());
        expect(metadata.token_endpoint).toBe(`${origin()}/oauth/token`);
        expect(metadata.client_id_metadata_document_supported).toBe(true);
        expect(metadata.token_endpoint_auth_methods_supported).toEqual(["none"]);
        expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
        expect(metadata.scopes_supported).toEqual(["mcp", "offline_access"]);
        expect(metadata.registration_endpoint).toBeUndefined();
    }
});

test("the resource answers 401 with where to sign in, without a token or with a bad one", async () => {
    const none = await fetch(url("/mcp"));
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toBe(
        `Bearer resource_metadata="${origin()}/.well-known/oauth-protected-resource/mcp", scope="mcp"`,
    );
    const bad = await callResource("not-a-token");
    expect(bad.status).toBe(401);
    expect(bad.headers.get("www-authenticate")).toContain('error="invalid_token"');
});

test("a sign-in gives tokens that act as the user at the resource, stored only as hashes", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.scope).toBe("mcp offline_access");

    const response = await callResource(tokens.access_token);
    expect(response.status).toBe(200);

    const sha256 = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
    const rows = await database.db<{ hash: string; kind: string; clientHost: string; scope: string }[]>`
        select t.hash, t.kind, s.client_host as "clientHost", s.scope
        from oauth_tokens t join sessions s on s.id = t.session_id join users u on u.id = s.user_id
        where u.username = ${user.username} order by t.kind`;
    expect(rows.map((row) => [row.kind, row.hash])).toEqual([
        ["access", sha256(tokens.access_token)],
        ["refresh", sha256(tokens.refresh_token)],
    ]);
    expect(rows[0]?.clientHost).toBe("client.example");
    expect(rows[0]?.scope).toBe("mcp offline_access");
});

test("an access token is not a session cookie, and a session cookie is not an access token", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    const me = await fetch(url("/api/auth/me"), { headers: { Cookie: `session=${tokens.access_token}` } });
    expect(await me.json()).toBeNull();
    expect((await callResource(user.cookie.slice("session=".length))).status).toBe(401);
});

test("before the redirect URI is trusted, a bad request is shown, never sent back", async () => {
    const cases: [Record<string, string | null>, string][] = [
        [{ client_id: "https://client.example/missing.json" }, "could not be fetched"],
        [{ client_id: "http://client.example/oauth/metadata.json" }, "HTTPS URL"],
        [{ client_id: "my-client" }, "HTTPS URL"],
        [{ client_id: "https://client.example/lies.json" }, "not its own URL"],
        [{ redirect_uri: "https://evil.example/callback" }, "redirect_uri"],
        [{ redirect_uri: "http://localhost:51234/elsewhere" }, "redirect_uri"],
        [{ redirect_uri: "http://127.0.0.1:51234/callback" }, "redirect_uri"],
    ];
    for (const [changes, message] of cases) {
        const response = await authorize(changes);
        expect(response.status).toBe(400);
        expect(response.headers.get("location")).toBeNull();
        expect(await response.text()).toContain(message);
    }
});

test("once the redirect URI is trusted, errors go back to it with the state and the issuer", async () => {
    const cases: [Record<string, string | null>, string][] = [
        [{ code_challenge: null }, "invalid_request"],
        [{ code_challenge_method: "plain" }, "invalid_request"],
        [{ response_type: "token" }, "unsupported_response_type"],
        [{ scope: "mcp admin" }, "invalid_scope"],
        [{ resource: "https://elsewhere.example/mcp" }, "invalid_target"],
    ];
    for (const [changes, error] of cases) {
        const response = await authorize(changes);
        expect(response.status).toBe(302);
        const back = new URL(response.headers.get("location") ?? "");
        expect(back.origin + back.pathname).toBe("http://localhost:51234/callback");
        expect(back.searchParams.get("error")).toBe(error);
        expect(back.searchParams.get("state")).toBe("the-state");
        expect(back.searchParams.get("iss")).toBe(origin());
    }
    // A trailing slash on the resource is the same resource.
    expect(requestIdOf(await authorize({ resource: `${resource()}/` }))).not.toBe("");
});

test("the consent page reads the request; allowing needs a login, refusing does not", async () => {
    const id = requestIdOf(await authorize());
    const request = await (await fetch(url(`/oauth/request?id=${id}`))).json();
    expect(request).toEqual({
        client: { id: CLIENT, host: "client.example", name: "Test Client" },
        scope: "mcp offline_access",
    });

    const anonymous = await answer(id, true);
    expect(anonymous.status).toBe(401);
    // Still waiting: the person logs in, then answers.
    const user = await signUp(server.url);
    const crossSite = await answer(id, true, user.cookie, { Origin: "https://evil.example" });
    expect(crossSite.status).toBe(403);
    const allowed = await answer(id, true, user.cookie);
    expect(allowed.status).toBe(200);
    expect(new URL((await allowed.json()).redirect).searchParams.get("code")).toBeTruthy();
    // Answered: gone.
    expect((await fetch(url(`/oauth/request?id=${id}`))).status).toBe(404);

    const refused = requestIdOf(await authorize());
    const { redirect } = await (await answer(refused, false)).json();
    const back = new URL(redirect);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe("the-state");
});

test("a code works once, for its client, redirect URI and PKCE verifier", async () => {
    const user = await signUp(server.url);
    async function code(): Promise<{ code: string; verifier: string }> {
        const { verifier, challenge } = pkce();
        const id = requestIdOf(await authorize({}, challenge));
        const { redirect } = await (await answer(id, true, user.cookie)).json();
        return { code: new URL(redirect).searchParams.get("code") ?? "", verifier };
    }
    const base = {
        grant_type: "authorization_code",
        redirect_uri: "http://localhost:51234/callback",
        client_id: CLIENT,
    };

    const first = await code();
    const wrongVerifier = await token({ ...base, code: first.code, code_verifier: pkce().verifier });
    expect(await wrongVerifier.json()).toMatchObject({ error: "invalid_grant" });
    // A failed exchange spends the code too.
    const retried = await token({ ...base, code: first.code, code_verifier: first.verifier });
    expect(retried.status).toBe(400);

    const second = await code();
    const otherClient = await token({
        ...base,
        client_id: "https://other.example/c.json",
        code: second.code,
        code_verifier: second.verifier,
    });
    expect(await otherClient.json()).toMatchObject({ error: "invalid_grant" });

    const third = await code();
    const ok = await token({ ...base, code: third.code, code_verifier: third.verifier });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const again = await token({ ...base, code: third.code, code_verifier: third.verifier });
    expect(await again.json()).toMatchObject({ error: "invalid_grant" });

    expect(await (await token({ grant_type: "password" })).json()).toMatchObject({ error: "unsupported_grant_type" });
    const json = await fetch(url("/oauth/token"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
    });
    expect(await json.json()).toMatchObject({ error: "invalid_request" });
});

test("refreshing rotates the refresh token, and a spent one coming back ends the grant", async () => {
    const user = await signUp(server.url);
    const first = await signIn(user);

    const refreshed = await refresh(first.refresh_token);
    expect(refreshed.status).toBe(200);
    const second: Tokens = await refreshed.json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect((await callResource(second.access_token)).status).toBe(200);

    expect(await (await refresh(second.refresh_token, "https://other.example/c.json")).json()).toMatchObject({
        error: "invalid_grant",
    });

    // The first refresh token again: someone has a copy. The whole grant ends.
    expect(await (await refresh(first.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
    expect((await callResource(second.access_token)).status).toBe(401);
    expect((await refresh(second.refresh_token)).status).toBe(400);
});

test("expired access tokens are refused, and a refresh extends the grant", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    await database.db`
        update oauth_tokens set expires_at = now() - interval '1 second'
        where kind = 'access' and session_id in (select s.id from sessions s join users u on u.id = s.user_id where u.username = ${user.username})`;
    expect((await callResource(tokens.access_token)).status).toBe(401);

    await database.db`
        update sessions set expires_at = now() + interval '1 day'
        where kind = 'oauth' and user_id = (select id from users where username = ${user.username})`;
    const refreshed: Tokens = await (await refresh(tokens.refresh_token)).json();
    expect((await callResource(refreshed.access_token)).status).toBe(200);
    const [grant] = await database.db<{ days: number }[]>`
        select extract(day from expires_at - now())::int as days from sessions
        where kind = 'oauth' and user_id = (select id from users where username = ${user.username})`;
    expect(grant?.days).toBeGreaterThanOrEqual(29);
});

test("a revoked token ends its grant; the revocation endpoint answers the same for unknown tokens", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    const revoke = (value: string) =>
        fetch(url("/oauth/revoke"), { method: "POST", body: new URLSearchParams({ token: value }) });
    expect((await revoke(tokens.refresh_token)).status).toBe(200);
    expect((await callResource(tokens.access_token)).status).toBe(401);
    expect((await revoke("never-issued")).status).toBe(200);
});

test("a password change ends the user's grants; logging out of the browser does not", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    const logout = await fetch(url("/auth/logout"), { method: "POST", headers: { Cookie: user.cookie }, body: "{}" });
    expect(logout.status).toBe(200);
    expect((await callResource(tokens.access_token)).status).toBe(200);

    const login = await fetch(url("/auth/login"), {
        method: "POST",
        body: JSON.stringify({ username: user.username, password: TEST_PASSWORD }),
    });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const change = await fetch(url("/auth/password"), {
        method: "POST",
        headers: { Cookie: cookie },
        body: JSON.stringify({ current: TEST_PASSWORD, password: "another long passphrase" }),
    });
    expect(change.status).toBe(200);
    expect((await callResource(tokens.access_token)).status).toBe(401);
});

test("listGrants and revokeGrant: the user's connected apps", async () => {
    const user = await signUp(server.url);
    const tokens = await signIn(user);
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${user.username}`;
    const userId = row?.id ?? 0;
    const grants = await listGrants(database.db, userId);
    expect(grants.map((grant) => grant.clientHost)).toEqual(["client.example"]);
    const other = await signUp(server.url);
    const [otherRow] = await database.db<{ id: number }[]>`select id from users where username = ${other.username}`;
    // Only the owner can end it.
    expect(await revokeGrant(database.db, otherRow?.id ?? 0, grants[0]?.id ?? "")).toBe(false);
    expect(await revokeGrant(database.db, userId, grants[0]?.id ?? "")).toBe(true);
    expect((await callResource(tokens.access_token)).status).toBe(401);
    expect(await listGrants(database.db, userId)).toEqual([]);
});

test("by default, client documents are fetched over HTTPS from public addresses only, and trustedClients narrows them", async () => {
    const strict = await createTestDatabase();
    const other = startServer({
        port: 0,
        db: strict.db,
        oauth: { trustedClients: ["https://claude.ai/oauth/claude-code-client-metadata"] },
    });
    const loose = startServer({ port: 0, db: strict.db });
    try {
        const ask = async (base: URL, clientId: string) =>
            (await fetch(new URL(`/oauth/authorize?client_id=${encodeURIComponent(clientId)}`, base))).text();
        expect(await ask(loose.url, "https://localhost/metadata.json")).toContain("not on the public internet");
        expect(await ask(loose.url, "https://127.0.0.1/metadata.json")).toContain("not on the public internet");
        expect(await ask(loose.url, "https://[::1]/metadata.json")).toContain("not on the public internet");
        expect(await ask(other.url, CLIENT)).toContain("not allowed here");
    } finally {
        await other.stop(true);
        await loose.stop(true);
        await strict.drop();
    }
});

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

test("the consent page: the client's host, a login first, then back to the client with a code", async () => {
    const view = new Bun.WebView({ width: 800, height: 600 });
    views.push(view);
    const user = await signUp(server.url);
    const id = requestIdOf(await authorize({ redirect_uri: new URL("/callback", server.url).href }));

    await view.navigate(url("/").href);
    await view.evaluate("fetch('/auth/logout', { method: 'POST', body: '{}' }).then((response) => response.status)");
    await view.navigate(url(`/oauth/consent?request=${id}`).href);
    await waitFor(view, "document.querySelector('#consent-client')?.textContent === 'client.example'");
    await waitFor(view, "document.querySelector('#consent-login a')?.getAttribute('href')?.startsWith('/login?next=')");

    await logInView(view, server.url, user, `/oauth/consent?request=${id}`);
    await waitFor(view, "document.querySelector('#consent-allow') !== null");
    await view.click("#consent-allow");
    await waitFor(view, "location.pathname === '/callback' && new URLSearchParams(location.search).has('code')");
    expect(await view.evaluate("new URLSearchParams(location.search).get('state')")).toBe("the-state");
}, 20_000);
