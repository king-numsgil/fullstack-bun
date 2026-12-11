// The one-off import of md-mcp's renders, on a stand-in vault folder: notes read (old configs
// without LoRAs included), ids and times from `created`, rows and files written, reruns skipped.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { callTimes, importOldRenders, readOldRenders } from "../server/renders/old-import.ts";
import { folderStorage, type Storage } from "../server/storage.ts";
import { ulidTime } from "../server/ulid.ts";
import { pngOf } from "./fake-tams.ts";

const root = join(import.meta.dir, "..", ".data", "test-files", `old-renders-${crypto.randomUUID()}`);
const vault = join(root, "renders");
let database: TestDatabase;
let storage: Storage;
let userId: number;

function note(job: string, created: string, seeds: string[], config: Record<string, unknown>): string {
    return [
        "---",
        `job: "${job}"`,
        'model: "1"',
        `seeds: ${JSON.stringify(seeds)}`,
        "credits: 1.2",
        `created: ${created}`,
        "---",
        "",
        `# Render ${job}`,
        "",
        "## Config",
        "",
        "```json",
        JSON.stringify(config, null, 4),
        "```",
        "",
    ].join("\n");
}

const base = {
    prompt: "a fox",
    negativePrompt: "blurry",
    model: "1",
    seed: -1,
    steps: 30,
    cfgScale: 7,
    sampler: "Euler a",
    width: 64,
    height: 96,
    clipSkip: 2,
    count: 1,
};

beforeAll(async () => {
    database = await createTestDatabase();
    storage = folderStorage(join(root, "bucket"));
    const [user] = await database.db<{ id: number }[]>`
        insert into users (username) values ('importer') returning id`;
    userId = user?.id ?? 0;

    const png = pngOf(64, 96);
    await mkdir(join(vault, "2026-10-14"), { recursive: true });
    await mkdir(join(vault, "2026-10-15"), { recursive: true });
    // An old config (no loras, embeddings, upscale) and two calls of the same second.
    await Bun.write(join(vault, "2026-10-14", "100.md"), note("100", "2026-10-14T22:44:50Z", ["7"], base));
    await Bun.write(join(vault, "2026-10-14", "100-1.png"), png);
    await Bun.write(
        join(vault, "2026-10-15", "200.md"),
        note("200", "2026-10-15T10:00:00Z", ["8", "9"], {
            ...base,
            count: 2,
            loras: [{ model: "5", weight: 0.7 }],
            embeddings: [],
            upscale: null,
        }),
    );
    await Bun.write(join(vault, "2026-10-15", "200-1.png"), png);
    await Bun.write(join(vault, "2026-10-15", "200-2.png"), png);
    await Bun.write(join(vault, "2026-10-15", "201.md"), note("201", "2026-10-15T10:00:00Z", ["10"], base));
    await Bun.write(join(vault, "2026-10-15", "201-1.png"), png);
    // Left out: no images beside it.
    await Bun.write(join(vault, "2026-10-15", "300.md"), note("300", "2026-10-15T11:00:00Z", [], base));
});

afterAll(async () => {
    await database.drop();
    await rm(root, { recursive: true, force: true });
});

test("reads the notes, and gives calls of one second a millisecond each", async () => {
    const { renders, problems } = await readOldRenders([vault]);
    expect(renders.map((render) => render.job)).toEqual(["100", "200", "201"]);
    expect(problems).toEqual(["renders/2026-10-15/300.md: no images beside it"]);
    const old = renders[0];
    expect(old?.config.loras).toEqual([]);
    expect(old?.config.upscale).toBeNull();
    expect(renders[1]?.images.map((image) => [image.position, image.seed])).toEqual([
        [0, "8"],
        [1, "9"],
    ]);
    const times = callTimes(renders);
    expect(times.get("200")).toBe(Date.parse("2026-10-15T10:00:00Z"));
    expect(times.get("201")).toBe(Date.parse("2026-10-15T10:00:00Z") + 1);
});

test("writes the calls, their renders and files, dated from the notes", async () => {
    const { renders } = await readOldRenders([vault]);
    const report = await importOldRenders(database.db, storage, renders, { userId, clientHost: "claude.ai" });
    expect(report).toEqual({ imported: 3, images: 4, skipped: 0, failed: [] });

    const calls = await database.db<{ id: string; job: string; createdAt: Date; finishedAt: Date; params: unknown }[]>`
        select id, tams_job_id as job, created_at as "createdAt", finished_at as "finishedAt", params
        from generations where user_id = ${userId} order by id`;
    expect(calls.map((call) => call.job)).toEqual(["100", "200", "201"]);
    for (const call of calls) {
        expect(call.createdAt.getTime()).toBe(ulidTime(call.id).getTime());
        expect(call.finishedAt.getTime()).toBe(call.createdAt.getTime());
    }
    expect(calls[2]?.createdAt.toISOString()).toBe("2026-10-15T10:00:00.001Z");
    expect(calls[1]?.params).toMatchObject({ count: 2, loras: [{ model: "5", weight: 0.7 }], upscale: null });

    const images = await database.db<{ key: string; thumbKey: string; width: number; seed: string }[]>`
        select key, thumb_key as "thumbKey", width, seed from generation_images
        where generation_id = ${calls[1]?.id ?? ""} order by position`;
    expect(images.map((image) => [image.width, image.seed])).toEqual([
        [64, "8"],
        [64, "9"],
    ]);
    for (const image of images) {
        expect(await storage.stat(image.key)).not.toBeNull();
        expect(await storage.stat(image.thumbKey)).not.toBeNull();
    }
});

test("a rerun skips what is there; a dry run writes nothing", async () => {
    const { renders } = await readOldRenders([vault]);
    expect(await importOldRenders(database.db, storage, renders, { userId, clientHost: null })).toEqual({
        imported: 0,
        images: 0,
        skipped: 3,
        failed: [],
    });
    await database.db`delete from generations where tams_job_id = '201'`;
    const dry = await importOldRenders(database.db, storage, renders, { userId, clientHost: null, dryRun: true });
    expect(dry).toEqual({ imported: 1, images: 1, skipped: 2, failed: [] });
    const [count] = await database.db<{ n: number }[]>`select count(*)::int as n from generations`;
    expect(count?.n).toBe(2);
});
