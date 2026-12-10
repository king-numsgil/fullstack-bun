// The service worker, served at /sw.js (server/pwa.ts) and registered by app/main.tsx in
// production only. It never keeps notes or any data, only the app itself (TODO.md, "numsgil.co
// as a PWA"):
//
// - pages: from the network, the copy kept for when the network fails or the server is down
//   (502 to 504 from nginx), so the app opens and says which (its own check, not here);
// - built files (hashed names, at the root): from the cache once fetched, so a tab opened
//   before a deploy still finds its old chunks after the server dropped them;
// - everything else (procedures, uploads, the CDN): untouched.
//
// It is written as one function whose source the server sends: everything it uses is inside
// it or a browser global, never something from this module.

/** The few parts of a service worker's global scope used here (the DOM lib has none of them). */
interface WorkerScope {
    location: Location;
    clients: { claim(): Promise<void> };
    skipWaiting(): Promise<void>;
    addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
    addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
}
interface ExtendableEvent extends Event {
    waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
    request: Request;
    respondWith(response: Promise<Response>): void;
}

function serviceWorker(scope: WorkerScope): void {
    /** Bun's built files: a name, a hash of 8, an extension, at the root (`publicPath: "/"`). */
    const BUILT = /^\/[^/]+-[a-z0-9]{8}\.[a-z0-9]+$/;
    /** The page's HTML, the same at every address of the app. */
    const SHELL = "shell";
    const ASSETS = "assets";
    /** Older entries go first past this many (each deploy adds its chunks). */
    const MAX_ASSETS = 400;

    scope.addEventListener("install", (event) => event.waitUntil(scope.skipWaiting()));
    scope.addEventListener("activate", (event) => event.waitUntil(scope.clients.claim()));
    scope.addEventListener("fetch", (event) => {
        const request = event.request;
        if (request.method !== "GET") return;
        const url = new URL(request.url);
        if (url.origin !== scope.location.origin) return;
        if (request.mode === "navigate") {
            event.respondWith(page(request));
        } else if (BUILT.test(url.pathname)) {
            event.respondWith(built(request, event));
        }
    });

    async function page(request: Request): Promise<Response> {
        let response: Response;
        try {
            response = await fetch(request);
        } catch (error) {
            // Offline, or nothing answers at the address.
            const kept = await caches.match("/", { cacheName: SHELL });
            if (kept) return kept;
            throw error;
        }
        if (response.status >= 502 && response.status <= 504) {
            // nginx: the app's server is down.
            return (await caches.match("/", { cacheName: SHELL })) ?? response;
        }
        if (response.ok && (response.headers.get("content-type") ?? "").startsWith("text/html")) {
            const copy = response.clone();
            await (await caches.open(SHELL)).put("/", copy);
        }
        return response;
    }

    async function built(request: Request, event: FetchEvent): Promise<Response> {
        const cache = await caches.open(ASSETS);
        const kept = await cache.match(request);
        if (kept) return kept;
        const response = await fetch(request);
        if (response.ok) {
            await cache.put(request, response.clone());
            event.waitUntil(trim(cache));
        }
        return response;
    }

    async function trim(cache: Cache): Promise<void> {
        const keys = await cache.keys();
        for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) {
            await cache.delete(key);
        }
    }
}

/** The worker's script: the function above, called on the worker's global scope. */
export const serviceWorkerScript = `(${serviceWorker.toString()})(self);\n`;
