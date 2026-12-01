import type { LoadArgs } from "@numsgil/framework/router/router.tsx";
import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { rpc } from "@/app/rpc.ts";

/**
 * Starts as soon as the URL matches, while the page's code downloads, and stays live.
 * A non-numeric id fails the procedure's validation, which error.tsx shows.
 */
export const load = ({ params }: LoadArgs<"/todos/:id">) =>
    createLiveQuery(rpc, "todos.get", () => ({ id: Number(params().id) }));
