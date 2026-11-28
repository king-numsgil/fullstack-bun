import { lazy } from "solid-js";
import { createRouter, route } from "../framework/router/router.tsx";
import { createLiveQuery } from "../framework/rpc/solid.ts";
import { App } from "./App.tsx";
import NotFound from "./pages/NotFound.tsx";
import { TodoError } from "./pages/TodoError.tsx";
import { rpc } from "./rpc.ts";

// Lazy pages and layouts become their own chunks in production builds.
export const { Router, Link, navigate } = createRouter([
    route({
        path: "/",
        component: App,
        children: [
            route({ path: "", component: lazy(() => import("./pages/Home.tsx")) }),
            route({
                path: "todos",
                component: lazy(() => import("./pages/TodosLayout.tsx")),
                // The list stays mounted (and live) while moving between todos.
                load: () => createLiveQuery(rpc, "listTodos"),
                children: [
                    route({ path: "", component: lazy(() => import("./pages/TodosIndex.tsx")) }),
                    route({
                        path: ":id",
                        component: lazy(() => import("./pages/TodoPage.tsx")),
                        // Starts fetching while the page's chunk downloads, and stays live.
                        // A non-numeric id fails validation, which TodoError shows.
                        load: ({ params }) => createLiveQuery(rpc, "getTodo", () => ({ id: Number(params().id) })),
                        error: TodoError,
                    }),
                ],
            }),
            // Unknown paths render inside the root layout.
            route({ path: "*", component: NotFound }),
        ],
    }),
]);
