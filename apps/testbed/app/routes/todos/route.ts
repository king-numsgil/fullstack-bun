import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { rpc } from "@/app/rpc.ts";

/** The list stays mounted (and live) while moving between todos. */
export const load = () => createLiveQuery(rpc, "todos.list");
