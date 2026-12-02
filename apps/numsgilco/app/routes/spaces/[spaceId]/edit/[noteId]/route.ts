import type { LoadArgs } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { rpc } from "@/app/rpc.ts";

/** The note to edit (its Markdown comes only to editors). */
export const load = ({ params }: LoadArgs<"/spaces/:spaceId/edit/:noteId">) =>
    createLiveQuery(rpc, "notes.get", () => ({ noteId: params().noteId }));
