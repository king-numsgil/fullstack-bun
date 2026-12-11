// The one-off copy of md-mcp's renders (the vault's image-gen/renders/ and renders-oui/) into
// generations and generation_images, with their PNGs and thumbnails on the bucket. Each render
// note is `<job>.md` (front matter: job, seeds, credits, created; the call's config as a JSON
// block) beside its images `<job>-1.png`, `<job>-2.png`... The script is scripts/import-renders.ts.
//
// Ids come from each call's own time (the user's choice, 2026-12-10): `created` is to the
// second, so calls of the same second get a millisecond each, in file order. A call's images
// share its time (`position` orders them). created_at and finished_at are that time too, so the
// Gallery's months and list_renders' paging agree with the ids. A call is known by its TAMS job
// (`tams_job_id`): one already there is skipped, so a rerun picks up where one stopped.
import type { SQL } from "bun";
import { basename, dirname, join, relative } from "node:path";
import * as z from "zod";
import type { Storage } from "../storage.ts";
import { ulid, type Ulid } from "../ulid.ts";
import { asPng, sizeOf, thumbnail } from "./images.ts";
import { renderKeys } from "./store.ts";
import { UPSCALERS, type GenerateParams } from "./tams.ts";

const weighted = z.object({ model: z.string(), weight: z.number() });

/** A note's config block. Notes older than LoRAs and upscaling lack those keys. */
const configSchema = z.object({
    prompt: z.string(),
    negativePrompt: z.string().default(""),
    model: z.string(),
    seed: z.number(),
    steps: z.number(),
    cfgScale: z.number(),
    sampler: z.string(),
    width: z.number(),
    height: z.number(),
    clipSkip: z.number(),
    count: z.number(),
    loras: z.array(weighted).default([]),
    embeddings: z.array(weighted).default([]),
    upscale: z
        .object({
            upscaler: z.enum(UPSCALERS),
            scale: z.number(),
            steps: z.number(),
            denoisingStrength: z.number(),
        })
        .nullable()
        .default(null),
}) satisfies z.ZodType<GenerateParams>;

/** One old call, as its note and files say. */
export interface OldRender {
    /** The note, relative to its folder (for messages). */
    note: string;
    job: string;
    /** From `created:`, to the second. */
    created: Date;
    credits: number | null;
    config: GenerateParams;
    /** Its PNGs on disk, by position (file `-1` is position 0). */
    images: { path: string; position: number; seed: string | null }[];
}

/** What `created:`, `job:`... say: one line each. */
function frontMatter(text: string): Map<string, string> | null {
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!match?.[1]) return null;
    const fields = new Map<string, string>();
    for (const line of match[1].split(/\r?\n/)) {
        const at = line.indexOf(":");
        if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
    return fields;
}

/** A front matter value written as JSON (`"123"`, `["1", "2"]`), or as plain text. */
function jsonOr(value: string | undefined): unknown {
    if (value === undefined) return undefined;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
}

/** One note and its images, or why it cannot be imported. */
export async function readOldRender(folder: string, path: string): Promise<OldRender | string> {
    const note = relative(folder, path).replaceAll("\\", "/");
    const text = await Bun.file(path).text();
    const fields = frontMatter(text);
    if (!fields) return `${note}: no front matter`;
    const job = jsonOr(fields.get("job"));
    if (typeof job !== "string" || !/^\d+$/.test(job)) return `${note}: no job id`;
    const created = new Date(fields.get("created") ?? "");
    if (Number.isNaN(created.getTime())) return `${note}: no created time`;
    const credits = Number(fields.get("credits"));
    const seeds = jsonOr(fields.get("seeds"));
    const seedList = Array.isArray(seeds) ? seeds.map(String) : [];

    const block = /## Config\s*\r?\n```json\r?\n([\s\S]*?)\r?\n```/.exec(text);
    if (!block?.[1]) return `${note}: no config block`;
    let raw: unknown;
    try {
        raw = JSON.parse(block[1]);
    } catch {
        return `${note}: the config block is not JSON`;
    }
    const config = configSchema.safeParse(raw);
    if (!config.success) return `${note}: ${z.prettifyError(config.error)}`;

    const images: OldRender["images"] = [];
    const dir = dirname(path);
    for await (const file of new Bun.Glob(`${job}-*.png`).scan({ cwd: dir })) {
        const number = Number(/-(\d+)\.png$/.exec(file)?.[1]);
        if (!Number.isInteger(number) || number < 1) continue;
        images.push({ path: join(dir, file), position: number - 1, seed: seedList[number - 1] ?? null });
    }
    images.sort((a, b) => a.position - b.position);
    if (images.length === 0) return `${note}: no images beside it`;
    if (images.length > 4 || images.some((image) => image.position > 3)) return `${note}: more than 4 images`;
    return {
        note,
        job,
        created,
        credits: Number.isFinite(credits) && fields.has("credits") ? credits : null,
        config: config.data,
        images,
    };
}

/** Every render note under the folders (`*.md` at any depth), and those that cannot be read. */
export async function readOldRenders(folders: string[]): Promise<{ renders: OldRender[]; problems: string[] }> {
    const renders: OldRender[] = [];
    const problems: string[] = [];
    for (const folder of folders) {
        const notes: string[] = [];
        for await (const file of new Bun.Glob("**/*.md").scan({ cwd: folder })) notes.push(join(folder, file));
        notes.sort();
        for (const path of notes) {
            const read = await readOldRender(folder, path);
            if (typeof read === "string") problems.push(`${basename(folder)}/${read}`);
            else renders.push(read);
        }
    }
    return { renders, problems };
}

/**
 * Each call's time, in milliseconds: its `created` second, plus one millisecond for each call
 * of the same second before it in file order (the folders' order, then the notes'). Two
 * notes of one job (none expected) keep the first.
 */
export function callTimes(renders: OldRender[]): Map<string, number> {
    const order = renders.map((render, index) => ({ render, index }));
    order.sort((a, b) => a.render.created.getTime() - b.render.created.getTime() || a.index - b.index);
    const times = new Map<string, number>();
    let second = Number.NaN;
    let next = 0;
    for (const { render } of order) {
        if (times.has(render.job)) continue;
        const base = render.created.getTime();
        if (base !== second) {
            second = base;
            next = 0;
        }
        times.set(render.job, base + next++);
    }
    return times;
}

export interface ImportOptions {
    userId: number;
    /** The calls' client host (`claude.ai`), or null: the Gallery filters by it. */
    clientHost: string | null;
    /** Read and convert everything, write nothing. */
    dryRun?: boolean;
    /** Calls handled at once (the bucket's uploads dominate). Default 4. */
    concurrency?: number;
    log?: (line: string) => void;
}

export interface ImportReport {
    imported: number;
    images: number;
    /** Already there (by TAMS job). */
    skipped: number;
    failed: string[];
}

/** Brings the renders in as `userId`'s calls. */
export async function importOldRenders(
    db: SQL,
    storage: Storage,
    renders: OldRender[],
    options: ImportOptions,
): Promise<ImportReport> {
    const log = options.log ?? (() => undefined);
    const times = callTimes(renders);
    const known = new Set(
        (
            await db<{ job: string }[]>`
                select tams_job_id as job from generations
                where user_id = ${options.userId} and tams_job_id is not null`
        ).map((row) => row.job),
    );
    const report: ImportReport = { imported: 0, images: 0, skipped: 0, failed: [] };
    const queue = renders.filter((render) => {
        if (!known.has(render.job)) {
            known.add(render.job);
            return true;
        }
        report.skipped++;
        return false;
    });
    const total = queue.length;
    let done = 0;

    async function one(render: OldRender): Promise<void> {
        const time = times.get(render.job) ?? render.created.getTime();
        const made: { id: Ulid; position: number; seed: string | null; png: Uint8Array; thumb: Uint8Array }[] = [];
        for (const image of render.images) {
            const png = await asPng(await Bun.file(image.path).bytes());
            made.push({ ...image, id: ulid(time), png, thumb: await thumbnail(png) });
        }
        const sizes = await Promise.all(made.map((image) => sizeOf(image.png)));
        if (!options.dryRun) {
            const id = ulid(time);
            const at = new Date(time);
            const { prompt, negativePrompt, model, ...rest } = render.config;
            for (const image of made) {
                const keys = renderKeys(image.id);
                await storage.put(keys.png, image.png, { public: true });
                await storage.put(keys.thumb, image.thumb, { public: true });
            }
            try {
                await db.begin(async (tx) => {
                    await tx`
                        insert into generations (id, user_id, client_host, prompt, negative_prompt, model, params,
                            status, tams_job_id, credits, created_at, finished_at)
                        values (${id}, ${options.userId}, ${options.clientHost}, ${prompt}, ${negativePrompt},
                            ${model}, ${JSON.stringify(rest)}::text::jsonb, 'done', ${render.job}, ${render.credits},
                            ${at}, ${at})`;
                    for (const [i, image] of made.entries()) {
                        const keys = renderKeys(image.id);
                        await tx`
                            insert into generation_images
                                (id, generation_id, position, key, url, thumb_key, thumb_url, width, height, size, seed)
                            values (${image.id}, ${id}, ${image.position}, ${keys.png}, ${storage.publicUrl(keys.png)},
                                ${keys.thumb}, ${storage.publicUrl(keys.thumb)}, ${sizes[i]?.width},
                                ${sizes[i]?.height}, ${image.png.byteLength}, ${image.seed})`;
                    }
                });
            } catch (error) {
                for (const image of made) {
                    const keys = renderKeys(image.id);
                    await storage.remove(keys.png).catch(() => undefined);
                    await storage.remove(keys.thumb).catch(() => undefined);
                }
                throw error;
            }
        }
        report.imported++;
        report.images += made.length;
        log(`[${++done}/${total}] ${render.note}: ${made.length} image(s), ${new Date(time).toISOString()}`);
    }

    let next = 0;
    const workers = Array.from({ length: Math.max(1, options.concurrency ?? 4) }, async () => {
        while (next < queue.length) {
            const render = queue[next++];
            if (!render) break;
            try {
                await one(render);
            } catch (error) {
                done++;
                const message = `${render.note}: ${error instanceof Error ? error.message : String(error)}`;
                report.failed.push(message);
                log(`[${done}/${total}] FAILED ${message}`);
            }
        }
    });
    await Promise.all(workers);
    return report;
}
