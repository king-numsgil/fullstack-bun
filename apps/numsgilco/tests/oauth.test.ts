// numsgil.co as an OAuth authorization server, for the MCP endpoint: the wiring only (the
// framework's tests are the testbed's). The client is a fake with a metadata document served
// by `fetchClientMetadata`; its tokens are tried with bare JSON-RPC calls to /mcp (the tools
// themselves are mcp.test.ts's).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, newDiscordAccount, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp } from "./auth-helpers.ts";

const CLIENT = "https://client.example/oauth/metadata.json";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;

const url = (path: string) => new URL(path, server.url);
const resource = () => `${url("/").origin}/mcp`;
/** The fake client's own callback: a page of the test server, so a browser can land there. */
const callback = () => url("/callback").href;

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({
        port: 0,
        db: database.db,
        discord: fakeDiscord.login,
        oauth: {
            fetchClientMetadata: async (clientId) => {
                if (clientId !== CLIENT) {
                    throw new Error("not found");
                }
                return {
                    client_id: CLIENT,
                    client_name: "Test Client",
                    redirect_uris: [callback()],
                    token_endpoint_auth_method: "none",
                };
            },
        },
    });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

/** A PKCE pair, and the authorize URL that uses it. */
function authorizeUrl(): { href: string; verifier: string } {
    const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const query = new URLSearchParams({
        response_type: "code",
        client_id: CLIENT,
        redirect_uri: callback(),
        code_challenge: new Bun.CryptoHasher("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        state: "the-state",
        scope: "mcp offline_access",
        resource: resource(),
    });
    return { href: url(`/oauth/authorize?${query}`).href, verifier };
}

async function exchange(code: string, verifier: string): Promise<{ access_token: string }> {
    const response = await fetch(url("/oauth/token"), {
        method: "POST",
        body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            code_verifier: verifier,
            redirect_uri: callback(),
            client_id: CLIENT,
            resource: resource(),
        }),
    });
    expect(response.status).toBe(200);
    return response.json();
}

/** A JSON-RPC request to /mcp (by default a tools/list), with this access token if any. */
const mcp = (accessToken?: string, method = "tools/list", params?: unknown) =>
    fetch(url("/mcp"), {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params === undefined ? {} : { params }) }),
    });

/** What list_directory("/") answers with this token: the grant's user's spaces. */
async function spacesSeenWith(accessToken: string): Promise<string> {
    const response = await mcp(accessToken, "tools/call", { name: "list_directory", arguments: { path: "/" } });
    expect(response.status).toBe(200);
    // A request without the 2026 envelope gets the SDK's 2025-era answer: an SSE stream
    // whose one event is the JSON-RPC response.
    const text = await response.text();
    const json = text.trimStart().startsWith("{")
        ? text
        : (text.split("\n").find((line) => line.startsWith("data: ")) ?? "").slice("data: ".length);
    const body = JSON.parse(json) as { result: { content: { text: string }[] } };
    return body.result.content.map((part) => part.text).join("");
}

test("/mcp without a token answers the 401 that points a client to the sign-in", async () => {
    const response = await mcp();
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain(`resource_metadata="${url("/.well-known/oauth-protected-resource/mcp").href}"`);
    const metadata = await (await fetch(url("/.well-known/oauth-protected-resource/mcp"))).json();
    expect(metadata.resource).toBe(resource());
    const issuer = await (await fetch(url("/.well-known/oauth-authorization-server"))).json();
    expect(issuer.authorization_endpoint).toBe(url("/oauth/authorize").href);
});

test("a Discord-logged-in user allows the client, whose token then acts as them", async () => {
    const user = await signUp(server.url);
    const name = `Space ${crypto.randomUUID().slice(0, 8)}`;
    expect((await call(server.url, user, "spaces.create", { name })).status).toBe(200);
    const { href, verifier } = authorizeUrl();
    const consentPage = (await fetch(href, { redirect: "manual" })).headers.get("location") ?? "";
    const request = new URL(consentPage, server.url).searchParams.get("request") ?? "";
    const answered = await fetch(url("/oauth/answer"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: user.cookie },
        body: JSON.stringify({ request, allow: true }),
    });
    const { redirect } = (await answered.json()) as { redirect: string };
    const { access_token } = await exchange(new URL(redirect).searchParams.get("code") ?? "", verifier);

    expect((await mcp(access_token)).status).toBe(200);
    expect(await spacesSeenWith(access_token)).toBe(`[DIR] ${name}`);

    // Logging the browser out leaves the grant alone.
    await fetch(url("/auth/logout"), { method: "POST", headers: { Cookie: user.cookie }, body: "{}" });
    expect((await mcp(access_token)).status).toBe(200);
});

test("the consent page, logged out: Discord first, back to the question, then to the client", async () => {
    const view = new Bun.WebView();
    const previous = fakeDiscord.account;
    try {
        const account = newDiscordAccount();
        fakeDiscord.account = account;
        // WebViews share cookies: start logged out.
        await view.navigate(url("/").href);
        await view.evaluate(
            "fetch('/auth/logout', { method: 'POST', body: '{}' }).then((response) => response.status)",
        );

        const { href, verifier } = authorizeUrl();
        await view.navigate(href);
        await waitFor(view, "document.querySelector('#consent-client')?.textContent === 'client.example'");
        await waitFor(view, "!!document.querySelector('#consent-login')");
        await view.click("#consent-login");

        await waitFor(view, "!!document.querySelector('#consent-allow')");
        expect(await view.evaluate("location.pathname")).toBe("/oauth/consent");
        await view.click("#consent-allow");

        await waitFor(view, "location.pathname === '/callback'");
        const landed = new URL(String(await view.evaluate("location.href")));
        expect(landed.searchParams.get("state")).toBe("the-state");
        const { access_token } = await exchange(landed.searchParams.get("code") ?? "", verifier);
        expect((await mcp(access_token)).status).toBe(200);
        // The Discord account just made: a new user, without spaces.
        expect(await spacesSeenWith(access_token)).toBe("You have no spaces yet: create one in the app.");
    } finally {
        fakeDiscord.account = previous;
        view.close();
    }
}, 30_000);

test("behind a proxy, PUBLIC_ORIGIN is the public address: OAuth's URLs, the Discord redirect, the origin checks", async () => {
    // Read when the server is created, so it can be put back right after.
    const before = process.env.PUBLIC_ORIGIN;
    process.env.PUBLIC_ORIGIN = "https://notes.example";
    let proxied: ReturnType<typeof startServer>;
    try {
        proxied = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    } finally {
        if (before === undefined) {
            delete process.env.PUBLIC_ORIGIN;
        } else {
            process.env.PUBLIC_ORIGIN = before;
        }
    }
    try {
        const at = (path: string) => new URL(path, proxied.url);
        const metadata = await (await fetch(at("/.well-known/oauth-protected-resource/mcp"))).json();
        expect(metadata.resource).toBe("https://notes.example/mcp");
        const unauthorized = await fetch(at("/mcp"), { method: "POST" });
        expect(unauthorized.headers.get("www-authenticate")).toContain(
            'resource_metadata="https://notes.example/.well-known/oauth-protected-resource/mcp"',
        );

        const toDiscord = await fetch(at("/auth/discord"), { redirect: "manual" });
        const authorize = new URL(toDiscord.headers.get("location") ?? "");
        expect(authorize.searchParams.get("redirect_uri")).toBe("https://notes.example/auth/discord/callback");

        // The browser's Origin is the public one, not the http:// address the server sees. (The
        // login goes through the other server: this one's redirect leads to the public address.)
        const user = await signUp(server.url);
        const post = (origin: string) =>
            fetch(at("/api/spaces/create"), {
                method: "POST",
                headers: { Cookie: user.cookie, Origin: origin },
                body: JSON.stringify({ name: "Behind nginx" }),
            });
        expect((await post("https://notes.example")).status).toBe(200);
        expect((await post("https://evil.example")).status).toBe(403);

        // Logging out too (an HTTP route, not a procedure).
        const logout = (origin: string) =>
            fetch(at("/auth/logout"), { method: "POST", headers: { Cookie: user.cookie, Origin: origin }, body: "{}" });
        expect((await logout("https://evil.example")).status).toBe(403);
        expect((await logout("https://notes.example")).status).toBe(200);
    } finally {
        await proxied.stop(true);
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
    throw new Error(`Timed out waiting for: ${script}; at ${await view.evaluate("location.href")}`);
}
