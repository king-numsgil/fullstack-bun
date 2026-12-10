import { render } from "@solidjs/web";
import { applyStoredTheme } from "@numsgil/design";
import "@numsgil/design/fonts";
import "@/styled-system/styles.css";
import "./math.css";
import { Router } from "./router.ts";

const root = document.getElementById("root");
if (!root) {
    throw new Error("Missing #root element");
}

// Before the first render, so a remembered light theme does not flash dark.
applyStoredTheme();
// The web app manifest (server/pwa.ts), linked from here: in index.html, Bun's bundler takes
// the link for a file to bundle and fails to find it. Chrome reads a link added later too.
document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "/manifest.webmanifest" }));
render(() => <Router />, root);
