// The notes a new space starts with when its creator ticks "Start with the guide": a short
// guide, and inside it a kitchen sink showing every construct (tests/starter.test.ts checks
// that each one in app/markdown/constructs.ts appears there). The text is in the .md files.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { notes } from "../notes.ts";
import type { Ulid } from "../ulid.ts";
import kitchenSink from "./kitchen-sink.md" with { type: "text" };
import startHere from "./start-here.md" with { type: "text" };

export const STARTER_TITLES = { guide: "Start here", kitchenSink: "Kitchen sink" } as const;

export { kitchenSink as KITCHEN_SINK_BODY };

/** Adds the starter notes to `spaceId`, as `owner`'s private notes. */
export async function addStarterNotes(db: SQL, owner: SessionUser, spaceId: Ulid): Promise<void> {
    const common = { tags: ["starter"], visibility: "private" as const, sharedWith: [], portraitId: null };
    const guide = await notes.create(db, owner, spaceId, {
        ...common,
        title: STARTER_TITLES.guide,
        body: startHere,
        parentId: null,
        // Reading and Next are for the kitchen sink's queries: a number to compute with, and
        // a note named by its title (followed as `Next.Status`).
        properties: [
            { key: "Status", value: "guide" },
            { key: "Reading", value: "3" },
            { key: "Next", value: STARTER_TITLES.kitchenSink },
        ],
    });
    await notes.create(db, owner, spaceId, {
        ...common,
        title: STARTER_TITLES.kitchenSink,
        body: kitchenSink,
        parentId: guide.id,
        // Read by its own query as `this.MinReading`.
        properties: [
            { key: "Status", value: "example" },
            { key: "MinReading", value: "2" },
        ],
    });
}
