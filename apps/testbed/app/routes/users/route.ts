import { createLiveQuery } from "@numsgil/framework/rpc/solid.ts";
import { rpc } from "@/app/rpc.ts";

/** Every user; the procedure refuses anyone who is not an admin (error.tsx shows it). */
export const load = () => createLiveQuery(rpc, "users.list");
