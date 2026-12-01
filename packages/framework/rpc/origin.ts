/**
 * Builds the check that a request comes from this site's own pages (or an allowed
 * origin, like "https://app.example.com"). Browsers send cookies with WebSocket
 * handshakes and cross-site form POSTs whatever page starts them, so without it
 * another site could act as your logged-in user (cross-site WebSocket hijacking,
 * CSRF). Requests without an Origin header (curl, servers, scripts) are not browsers
 * acting for a user, and pass.
 *
 * Behind a proxy that changes the Host header (HTTPS termination), the server's own
 * origin no longer matches the browser's: list the public one in `allowedOrigins`.
 */
export function createOriginCheck(allowedOrigins: readonly string[] = []): (request: Request) => boolean {
    const allowed = new Set(allowedOrigins);
    return (request) => {
        const origin = request.headers.get("origin");
        if (origin === null) {
            return true;
        }
        return allowed.has(origin) || origin === new URL(request.url).origin;
    };
}
