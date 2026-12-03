import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** The space's deleted notes (owner and editors), live. */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId/trash">) =>
    createLiveQuery(rpc, "trash.list", () => ({ spaceId: params().spaceId }));
