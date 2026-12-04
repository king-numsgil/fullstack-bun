// OAuth 2.1 details shared by the routes, the clients and the grants: errors as the spec
// writes them, canonical URLs (RFC 8707), redirect matching (RFC 8252) and PKCE (S256).

/**
 * An OAuth error (RFC 6749 §5.2): `error` is the spec's code (`invalid_grant`...),
 * `description` is for the developer reading the client's log.
 */
export class OAuthError extends Error {
    constructor(
        readonly error: string,
        readonly description: string,
        readonly status = 400,
    ) {
        super(`${error}: ${description}`);
        this.name = "OAuthError";
    }
}

/** 32 random bytes as base64url: codes, access and refresh tokens, consent request ids. */
export function randomToken(): string {
    return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

/**
 * A URL in the canonical form RFC 8707 asks resource indicators to take: lowercase scheme
 * and host, no default port, no fragment, no trailing slash. Null when it is not an
 * absolute http(s) URL. `URL` already lowercases and drops default ports.
 */
export function canonicalUrl(value: string): string | null {
    const url = URL.parse(value);
    if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {
        return null;
    }
    url.hash = "";
    const text = url.href;
    return text.endsWith("/") && url.search === "" ? text.slice(0, -1) : text;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether `given` is one of the client's `registered` redirect URIs. Exact, except for
 * loopback ones (http on localhost, 127.0.0.1 or [::1]), which match on any port: native
 * clients like Claude Code listen on a port chosen per sign-in (RFC 8252 §7.3).
 */
export function redirectMatches(registered: readonly string[], given: string): boolean {
    if (registered.includes(given)) {
        return true;
    }
    const target = URL.parse(given);
    if (target === null || target.protocol !== "http:" || !LOOPBACK.has(target.hostname)) {
        return false;
    }
    return registered.some((entry) => {
        const allowed = URL.parse(entry);
        return (
            allowed !== null &&
            allowed.protocol === "http:" &&
            allowed.hostname === target.hostname &&
            allowed.pathname === target.pathname &&
            allowed.search === target.search
        );
    });
}

/** RFC 7636: 43 to 128 characters of the unreserved set. */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** The S256 challenge for a verifier: base64url of its SHA-256. */
export function pkceChallenge(verifier: string): string {
    return new Bun.CryptoHasher("sha256").update(verifier).digest("base64url");
}

/** Whether `verifier` is the one `challenge` was made from (S256). */
export function pkceMatches(verifier: string, challenge: string): boolean {
    return VERIFIER.test(verifier) && pkceChallenge(verifier) === challenge;
}

/** The answer of the token and revocation endpoints: JSON that no cache keeps. */
export function tokenResponse(body: unknown, status = 200): Response {
    return Response.json(body, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
}

/** An OAuthError as the token endpoint answers it. */
export function errorResponse(error: OAuthError): Response {
    return tokenResponse({ error: error.error, error_description: error.description }, error.status);
}
