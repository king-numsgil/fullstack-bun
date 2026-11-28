import { render } from "@solidjs/web";
import "@/styled-system/styles.css";
import { Router } from "./router.ts";

const root = document.getElementById("root");
if (!root) {
    throw new Error("Missing #root element");
}

render(() => <Router />, root);
