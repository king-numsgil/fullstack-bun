// What the page says when its connection to the server drops, and after a deploy (TODO.md,
// "numsgil.co as a PWA"): a toast naming the cause once it lasts, then "Connected again.",
// then, in the built app, an offer to reload when the server came back with a new version.
import { toast } from "@numsgil/design";
import type { RpcClient } from "@numsgil/framework/rpc/client";
import { type Cause, diagnose } from "./connection-cause.ts";

/** Where the CDN's `health.txt` is (the server says, in `/api/health`), kept for when it is gone. */
const PROBE_KEY = "health-probe";
/** A drop shorter than this shows nothing: a deploy's restart, a reconnect after logging in. */
const QUIET_MS = 2000;
/** While it lasts, the cause is looked at again this often. */
const RECHECK_MS = 5000;
const TOAST_KEY = "connection";

const MESSAGES: Record<Cause, { message: string; tone: "warning" | "danger" }> = {
    up: { message: "Reconnecting…", tone: "warning" },
    down: { message: "The server is down. Reconnecting…", tone: "danger" },
    unreachable: { message: "numsgil.co can't be reached. Reconnecting…", tone: "danger" },
    offline: { message: "You're offline. Reconnecting…", tone: "warning" },
};

function storedProbe(): string | null {
    try {
        return localStorage.getItem(PROBE_KEY);
    } catch {
        return null;
    }
}

/** Asks the server where the CDN's probe is, while it answers, and keeps it. */
async function rememberProbe(): Promise<void> {
    try {
        const health: unknown = await (await fetch("/api/health", { cache: "no-store" })).json();
        if (typeof health === "object" && health !== null && "probe" in health && typeof health.probe === "string") {
            localStorage.setItem(PROBE_KEY, health.probe);
        }
    } catch {
        // Next time.
    }
}

/** The page's entry script, and the one the server's HTML names now: different after a deploy. */
async function newVersion(): Promise<boolean> {
    const mine = document.querySelector<HTMLScriptElement>("script[type=module][src]")?.getAttribute("src");
    try {
        const html = await (await fetch("/", { cache: "no-store" })).text();
        const theirs = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
        return mine !== undefined && theirs !== undefined && mine !== theirs;
    } catch {
        return false;
    }
}

/** Starts watching `rpc`'s connection, for the page's lifetime. */
export function watchConnection(rpc: Pick<RpcClient<unknown>, "connected" | "onConnectionChange">): void {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let recheck: ReturnType<typeof setInterval> | undefined;
    let shown = false;
    let openedBefore = rpc.connected;

    async function show() {
        const cause = await diagnose(storedProbe());
        if (rpc.connected) return;
        shown = true;
        toast({ key: TOAST_KEY, duration: null, ...MESSAGES[cause] });
    }

    function waitThenShow() {
        quiet = setTimeout(() => {
            void show();
            recheck = setInterval(() => void show(), RECHECK_MS);
        }, QUIET_MS);
    }

    if (rpc.connected) void rememberProbe();
    // A page opened without its server (the service worker's kept copy) never sees a drop.
    else waitThenShow();
    rpc.onConnectionChange((connected) => {
        clearTimeout(quiet);
        clearInterval(recheck);
        if (!connected) {
            waitThenShow();
            return;
        }
        void rememberProbe();
        // A first connection that came at once: nothing was lost, the HTML is the one just loaded.
        const lost = shown || openedBefore;
        openedBefore = true;
        if (shown) {
            shown = false;
            toast({ key: TOAST_KEY, message: "Connected again.", tone: "ok", duration: 3000 });
        }
        if (!lost) return;
        // In dev the server restarts on every save, with entry scripts of its own: built app only.
        if (process.env.NODE_ENV === "production") {
            void newVersion().then((changed) => {
                if (changed) {
                    toast({
                        key: "new-version",
                        message: "A new version of numsgil.co is ready.",
                        action: { label: "Reload", run: () => location.reload() },
                        duration: null,
                    });
                }
            });
        }
    });
}
