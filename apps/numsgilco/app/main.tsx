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
render(() => <Router />, root);
