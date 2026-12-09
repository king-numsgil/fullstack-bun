// The notes a new space starts with when its creator ticks "Start with the guide": a short
// guide, inside it a kitchen sink showing every construct (tests/starter.test.ts checks that
// each one in app/markdown/constructs.ts appears there), and inside that four members of an
// imaginary expedition for its queries to find. The text is in the .md files.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { notes, type NoteFields } from "../notes.ts";
import type { Ulid } from "../ulid.ts";
import example from "./example.md" with { type: "text" };
import kitchenSink from "./kitchen-sink.md" with { type: "text" };
import startHere from "./start-here.md" with { type: "text" };

export const STARTER_TITLES = { guide: "Start here", kitchenSink: "Kitchen sink" } as const;

export { kitchenSink as KITCHEN_SINK_BODY };

const property = (key: string, value: string | number) => ({ key, value: String(value) });

/**
 * The kitchen sink's properties: what its controls set (Speed, Angle, MinLevel, Lit, Pace),
 * read by its values, queries, meters and plots.
 */
const KITCHEN_SINK_PROPERTIES = [
    property("Status", "example"),
    property("Speed", 25),
    property("Angle", 45),
    property("MinLevel", 4),
    property("Lit", "true"),
    property("Pace", "steady"),
];

/** The expedition: a role, numbers to compute with, a status to group by, and a mentor named by title. */
export const EXAMPLES: { title: string; properties: [string, string | number][] }[] = [
    {
        title: "Ash",
        properties: [
            ["Role", "Scout"],
            ["Level", 4],
            ["HP", 22],
            ["MaxHP", 30],
            ["Strength", 12],
            ["Pack", 18],
            ["Gold", 85],
            ["Status", "ready"],
        ],
    },
    {
        title: "Bram",
        properties: [
            ["Role", "Warden"],
            ["Level", 6],
            ["HP", 41],
            ["MaxHP", 52],
            ["Strength", 16],
            ["Pack", 34],
            ["Gold", 140],
            ["Status", "resting"],
        ],
    },
    {
        title: "Corin",
        properties: [
            ["Role", "Scholar"],
            ["Level", 3],
            ["HP", 9],
            ["MaxHP", 18],
            ["Strength", 8],
            ["Pack", 12],
            ["Gold", 210],
            ["Status", "away"],
        ],
    },
    {
        title: "Dela",
        properties: [
            ["Role", "Smith"],
            ["Level", 5],
            ["HP", 30],
            ["MaxHP", 36],
            ["Strength", 15],
            ["Pack", 40],
            ["Gold", 60],
            ["Status", "ready"],
            ["Mentor", "Bram"],
        ],
    },
];

/** Adds the starter notes to `spaceId`, as `owner`'s private notes. */
export async function addStarterNotes(db: SQL, owner: SessionUser, spaceId: Ulid): Promise<void> {
    const common = { visibility: "private" as const, sharedWith: [], portraitId: null } satisfies Partial<NoteFields>;
    const guide = await notes.create(db, owner, spaceId, {
        ...common,
        tags: ["starter"],
        title: STARTER_TITLES.guide,
        body: startHere,
        parentId: null,
        properties: [property("Status", "guide")],
    });
    const sink = await notes.create(db, owner, spaceId, {
        ...common,
        tags: ["starter"],
        title: STARTER_TITLES.kitchenSink,
        body: kitchenSink,
        parentId: guide.id,
        properties: KITCHEN_SINK_PROPERTIES,
    });
    for (const member of EXAMPLES) {
        await notes.create(db, owner, spaceId, {
            ...common,
            tags: ["example"],
            title: member.title,
            body: example,
            parentId: sink.id,
            properties: member.properties.map(([key, value]) => property(key, value)),
        });
    }
}
