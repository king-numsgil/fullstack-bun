/**
 * The site's public origin, from the PUBLIC_ORIGIN variable ("https://numsgil.co"), or
 * undefined when it is not set. Behind a proxy that terminates HTTPS, the server receives
 * `http://` requests and cannot tell its public address from them: every origin check
 * allows this one, and the Discord redirect and the OAuth URLs default to it. Read when
 * each of those is created, so set it before starting the server.
 */
export function publicOrigin(): string | undefined {
    const value = process.env.PUBLIC_ORIGIN;
    if (!value) {
        return undefined;
    }
    let origin = "null";
    try {
        origin = new URL(value).origin;
    } catch {
        // Reported below, with values that parse but have no origin ("foo:bar").
    }
    if (origin === "null") {
        throw new Error(`PUBLIC_ORIGIN is not a URL: "${value}". Expected an origin like "https://example.com".`);
    }
    if (origin !== value) {
        throw new Error(
            `PUBLIC_ORIGIN must be an origin alone, like "${origin}" (no path or trailing slash): "${value}".`,
        );
    }
    return origin;
}

/**
 * Builds the check that a request comes from this site's own pages (or an allowed
 * origin, like "https://app.example.com"). Browsers send cookies with WebSocket
 * handshakes and cross-site form POSTs whatever page starts them, so without it
 * another site could act as your logged-in user (cross-site WebSocket hijacking,
 * CSRF). Requests without an Origin header (curl, servers, scripts) are not browsers
 * acting for a user, and pass.
 *
 * The site's own origin is always allowed: the request's, and PUBLIC_ORIGIN (see
 * `publicOrigin`), which is how it is known behind a proxy that terminates HTTPS.
 */
export function createOriginCheck(allowedOrigins: readonly string[] = []): (request: Request) => boolean {
    const allowed = new Set(allowedOrigins);
    const site = publicOrigin();
    if (site) {
        allowed.add(site);
    }
    return (request) => {
        const origin = request.headers.get("origin");
        if (origin === null) {
            return true;
        }
        return allowed.has(origin) || origin === new URL(request.url).origin;
    };
}
