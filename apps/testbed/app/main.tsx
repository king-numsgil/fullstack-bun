import { render } from "@solidjs/web";
import "@numsgil/framework/design/fonts.ts";
import { applyStoredTheme } from "@numsgil/framework/design/theme.ts";
import "@/styled-system/styles.css";
import { Router } from "./router.ts";

const root = document.getElementById("root");
if (!root) {
    throw new Error("Missing #root element");
}

// Before the first render, so a remembered light theme does not flash dark.
applyStoredTheme();
render(() => <Router />, root);
