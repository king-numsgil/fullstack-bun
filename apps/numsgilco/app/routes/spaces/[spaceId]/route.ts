import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** The space and its notes stay mounted (and live) while notes open inside its page. */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId">) => {
    const input = () => ({ spaceId: params().spaceId });
    return {
        space: createLiveQuery(rpc, "spaces.get", input),
        tree: createLiveQuery(rpc, "notes.tree", input),
    };
};
