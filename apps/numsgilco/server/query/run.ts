// Computing a body before it renders (rendering is synchronous, as links are looked up
// first): load the notes its reader may see (load.ts), then compute it with the shared code
// (app/markdown/compute/outcomes.ts), the same the browser will use.
//
// The layers, each usable alone: parse (app/markdown/query.ts), load (load.ts), execute
// (app/markdown/compute/evaluate.ts: rows of cells, values), show (app/markdown/compute/outputs.ts).
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { computeBody, computesAnything, type BodyOutcomes, type QuerySelf } from "@/app/markdown/compute/outcomes.ts";
import type { Ulid } from "../ulid.ts";
import { loadQueryNotes } from "./load.ts";

const NOTHING: BodyOutcomes = {
    queries: new Map(),
    inline: new Map(),
    blocks: new Map(),
    notices: [],
    titles: new Set(),
};

/** Computes `body` for `viewer`, in `spaceId`; `self` is the note it is, if any. Loads nothing when it computes nothing. */
export async function runBody(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    self: QuerySelf | null,
    body: string,
): Promise<BodyOutcomes> {
    if (!computesAnything(body)) return NOTHING;
    return computeBody(await loadQueryNotes(db, viewer, spaceId), self, body);
}
