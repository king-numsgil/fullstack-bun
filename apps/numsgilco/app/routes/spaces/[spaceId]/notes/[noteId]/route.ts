import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** The note, rendered for the caller; live, so an edit anywhere in the space shows up. */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId/notes/:noteId">) =>
    createLiveQuery(rpc, "notes.get", () => ({ noteId: params().noteId }));
