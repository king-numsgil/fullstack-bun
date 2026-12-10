// Why the server does not answer (app/connection.ts says it). Imports nothing, so tests run
// it without a page (tests/connection.test.ts).

export type Cause = "up" | "down" | "unreachable" | "offline";

/**
 * Tells apart what can keep the page from its server: nginx answering 502 to 504 (the app's
 * server is down), no answer from the site while the CDN answers (the droplet is
 * unreachable), or no answer from either (the reader is offline). With no CDN to ask, the
 * browser's own idea of being online decides between the last two. "up" when the site
 * answers after all (the socket is on its way back).
 */
export async function diagnose(
    probe: string | null,
    get: (url: string, init: RequestInit) => Promise<Response> = fetch,
    onLine = navigator.onLine,
): Promise<Cause> {
    try {
        const response = await get("/api/health", { cache: "no-store" });
        return response.ok ? "up" : "down";
    } catch {
        // Nothing answered at the site's address.
    }
    if (probe === null) {
        return onLine ? "unreachable" : "offline";
    }
    try {
        // Only whether anything answers: an opaque answer is enough.
        await get(probe, { mode: "no-cors", cache: "no-store" });
        return "unreachable";
    } catch {
        return "offline";
    }
}
