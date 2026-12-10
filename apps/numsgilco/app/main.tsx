import { render } from "@solidjs/web";
import { applyStoredTheme } from "@numsgil/design";
import "@numsgil/design/fonts";
import "@/styled-system/styles.css";
import "./math.css";
import { watchConnection } from "./connection.ts";
import { Router } from "./router.ts";
import { rpc } from "./rpc.ts";

const root = document.getElementById("root");
if (!root) {
    throw new Error("Missing #root element");
}

// Before the first render, so a remembered light theme does not flash dark.
applyStoredTheme();
// The web app manifest (server/pwa.ts), linked from here: in index.html, Bun's bundler takes
// the link for a file to bundle and fails to find it. Chrome reads a link added later too.
document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "/manifest.webmanifest" }));
// The service worker (server/service-worker.ts), in production only: in dev it would keep
// built files that hot reloading replaces. Bun writes the mode in at bundling, in both.
if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
            console.warn("The service worker did not register:", error);
        });
    });
}
// Toasts when the connection drops (naming why), comes back, or brings a new version.
watchConnection(rpc);
render(() => <Router />, root);
