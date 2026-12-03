#!/usr/bin/env bun
// Fills a space with generated notes, to see how the app copes with many of them:
// `bun run seed <username> [notes] [depth]` adds a new space, owned by that user, to the dev
// database (or DATABASE_URL's). Tests import `seedSpace` to build the same shapes.
import { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { notes, type NoteFields } from "@/server/notes.ts";
import { spaces } from "@/server/spaces.ts";

export interface SeedOptions {
    /** How many notes, the deep chain included. Default 2000. */
    count?: number;
    /** How deep the bushy part goes (the top is depth 0). Default 8. */
    depth?: number;
    /** A single line of notes, each inside the previous one. Default 40. */
    chain?: number;
    /** Same seed, same space. Default 1. */
    seed?: number;
    name?: string;
}

const WORDS = (
    "ash brine cairn delta ember fen glacier harbor isle juniper keep loom marsh nadir oath pyre quartz rune " +
    "saltmarch tide umber vale wyrm yarrow zenith boson quark lepton tensor field spinor metric gauge orbit " +
    "photon entropy lattice vector scalar flux"
).split(" ");
const TAGS = WORDS.slice(0, 40);
const FORMULAS = [
    "$E = mc^2$",
    "$$\\nabla \\cdot \\mathbf E = \\frac{\\rho}{\\varepsilon_0}$$",
    "$S = k_B \\ln \\Omega$",
    "$$R_{\\mu\\nu} - \\tfrac12 R g_{\\mu\\nu} = 8\\pi G T_{\\mu\\nu}$$",
];

/** mulberry32: a small seeded generator, so a seed always gives the same space. */
function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * A new space of `owner`'s with generated notes: a chain `chain` deep, then a bushy tree
 * (up to `depth` levels) with tags, [[links]] between notes (and to notes that do not
 * exist), and some math. Returns the space's id and the notes, in creation order.
 */
export async function seedSpace(
    db: SQL,
    owner: SessionUser,
    options: SeedOptions = {},
): Promise<{ spaceId: string; notes: { id: string; title: string; parentId: string | null }[] }> {
    const count = options.count ?? 2000;
    const maxDepth = options.depth ?? 8;
    const chain = Math.min(options.chain ?? 40, count);
    const next = random(options.seed ?? 1);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;

    const space = await spaces.create(db, owner, options.name ?? `Seeded: ${count} notes`);
    const made: { id: string; title: string; parentId: string | null; depth: number }[] = [];

    for (let i = 0; i < count; i++) {
        let parent: (typeof made)[number] | undefined;
        if (i < chain) {
            parent = made[i - 1];
        } else if (next() > 0.15) {
            // Mostly under a recent note, so branches grow deep as well as wide.
            const recent = made.slice(Math.max(chain, made.length - 200)).filter((note) => note.depth < maxDepth);
            parent = recent.length > 0 ? pick(recent) : undefined;
        }
        const title =
            i < chain
                ? `Deep ${i + 1}`
                : `${pick(WORDS)} ${pick(WORDS)} ${i + 1}`.replace(/^./, (c) => c.toUpperCase());
        const links =
            made.length === 0 ? [] : Array.from({ length: Math.floor(next() * 4) }, () => `[[${pick(made).title}]]`);
        if (next() < 0.05) links.push(`[[Unwritten ${i}]]`);
        const fields: NoteFields = {
            title,
            body: [
                `Generated note ${i + 1}. See ${links.join(", ") || "nothing yet"}.`,
                next() < 0.1 ? pick(FORMULAS) : "",
            ].join("\n\n"),
            parentId: parent?.id ?? null,
            tags: [...new Set(Array.from({ length: Math.floor(next() * 4) }, () => pick(TAGS)))],
            properties: next() < 0.3 ? [{ key: "Status", value: pick(["draft", "canon", "idea"]) }] : [],
            visibility: next() < 0.8 ? "private" : "members",
            sharedWith: [],
            portraitId: null,
        };
        const note = await notes.create(db, owner, space.id, fields);
        made.push({ id: note.id, title, parentId: fields.parentId, depth: parent ? parent.depth + 1 : 0 });
    }
    return { spaceId: space.id, notes: made.map(({ id, title, parentId }) => ({ id, title, parentId })) };
}

if (import.meta.main) {
    const [username, count, depth] = process.argv.slice(2);
    if (!username) {
        console.error("Usage: bun run seed <username> [notes = 2000] [depth = 8]");
        process.exit(1);
    }
    // DATABASE_URL when set, the dev server's local database otherwise (running or not).
    let db: SQL;
    let stop = async (): Promise<void> => undefined;
    if (process.env.DATABASE_URL) {
        db = new SQL(process.env.DATABASE_URL);
    } else {
        const { startDevDatabase } = await import("@numsgil/framework/db");
        const dev = await startDevDatabase();
        db = dev.db;
        stop = () => dev.local.stop();
    }
    const [owner] = await db<SessionUser[]>`
        select id, username, role from users where lower(username) = lower(${username})`;
    if (!owner) {
        console.error(`No user named ${username}`);
        process.exit(1);
    }
    const started = performance.now();
    const seeded = await seedSpace(db, owner, {
        count: count ? Number(count) : undefined,
        depth: depth ? Number(depth) : undefined,
    });
    console.log(
        `Seeded ${seeded.notes.length} notes for ${owner.username} in ${Math.round(performance.now() - started)} ms: /spaces/${seeded.spaceId}`,
    );
    await db.close();
    await stop();
}
