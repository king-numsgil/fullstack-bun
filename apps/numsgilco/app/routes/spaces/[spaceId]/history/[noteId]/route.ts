import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** Every version of the note (owner and editors), live: a save elsewhere adds one. */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId/history/:noteId">) =>
    createLiveQuery(rpc, "notes.history.list", () => ({ noteId: params().noteId }));
