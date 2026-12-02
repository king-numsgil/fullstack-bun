import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** The members (owner and editors only: readers get FORBIDDEN, which error.tsx shows). */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId/members">) => {
    const input = () => ({ spaceId: params().spaceId });
    return {
        space: createLiveQuery(rpc, "spaces.get", input),
        members: createLiveQuery(rpc, "spaces.members.list", input),
    };
};
