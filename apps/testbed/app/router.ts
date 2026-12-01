import { createRouter } from "@numsgil/framework/router/router.tsx";
import { routeTree } from "./routes.gen.ts";

/** The app's router, built from the routes/ folder (via the generated routes.gen.ts). */
export const { Router, Link, navigate, preload } = createRouter(routeTree);
