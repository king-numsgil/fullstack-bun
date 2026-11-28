import { render } from "@solidjs/web";
import "../styled-system/styles.css";
import { Router } from "./routes.ts";

const root = document.getElementById("root");
if (!root) {
    throw new Error("Missing #root element");
}

render(() => <Router />, root);
