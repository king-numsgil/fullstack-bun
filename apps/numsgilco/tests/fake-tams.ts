// A fake Tensor.Art for tests: jobs finish on the second look, serving gray images. A prompt
// containing REFUSE is refused at submission, FAIL ends its job FAILED, HOLD keeps it
// running until `release()`. Its first image is a JPEG (the server keeps PNGs), the others PNGs.
import { deflateSync } from "node:zlib";
import { createTams, type Tams } from "../server/renders/tams.ts";

/** Every render's size: portrait, larger than a thumbnail and a preview. */
export const RENDER_SIZE = { width: 1200, height: 1800 };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}

/** A gray RGB PNG of this size. */
export function pngOf(width: number, height: number): Uint8Array<ArrayBuffer> {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header.set([8, 2, 0, 0, 0], 8);
    // Each row: filter 0, then its pixels.
    const raw = new Uint8Array(height * (1 + width * 3)).fill(128);
    for (let y = 0; y < height; y++) raw[y * (1 + width * 3)] = 0;
    const parts = [
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw)),
        chunk("IEND", new Uint8Array()),
    ];
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

const PNG = pngOf(RENDER_SIZE.width, RENDER_SIZE.height);

interface FakeJob {
    id: string;
    prompt: string;
    count: number;
    looks: number;
}

export interface FakeTams {
    tams: Tams;
    /** The prompts submitted, in order. */
    submitted: string[];
    /** Lets HOLD jobs finish. */
    release(): void;
    stop(): Promise<void>;
}

export async function startFakeTams(): Promise<FakeTams> {
    const jobs = new Map<string, FakeJob>();
    const submitted: string[] = [];
    let released = false;
    const jpeg = new Uint8Array(await new Bun.Image(PNG).jpeg().bytes());

    // Typed by hand: its routes read its own URL.
    const server: Bun.Server<undefined> = Bun.serve({
        port: 0,
        routes: {
            "/v1/jobs": {
                POST: async (request) => {
                    if (request.headers.get("authorization") !== "Bearer test-key") {
                        return new Response("unauthorized", { status: 401 });
                    }
                    const body = (await request.json()) as {
                        stages: { inputInitialize?: { count: number }; diffusion?: { prompts: { text: string }[] } }[];
                    };
                    const prompt = body.stages[1]?.diffusion?.prompts[0]?.text ?? "";
                    const count = body.stages[0]?.inputInitialize?.count ?? 1;
                    if (prompt.includes("REFUSE")) return new Response("prompt refused", { status: 400 });
                    const job = { id: `job-${crypto.randomUUID()}`, prompt, count, looks: 0 };
                    jobs.set(job.id, job);
                    submitted.push(prompt);
                    return Response.json({ job: { id: job.id, status: "QUEUED" } });
                },
            },
            "/v1/jobs/:id": (request) => {
                const job = jobs.get(request.params.id);
                if (!job) return new Response("no job", { status: 404 });
                job.looks++;
                if (job.looks < 2 || (job.prompt.includes("HOLD") && !released)) {
                    return Response.json({ job: { id: job.id, status: "RUNNING" } });
                }
                if (job.prompt.includes("FAIL")) {
                    return Response.json({
                        job: { id: job.id, status: "FAILED", failedInfo: { reason: "NSFW filter" } },
                    });
                }
                const images = Array.from({ length: job.count }, (_, i) => ({
                    id: `${job.id}-${i}`,
                    url: new URL(`/images/${i === 0 ? "a.jpg" : "b.png"}`, server.url).href,
                    meta: { image: RENDER_SIZE },
                }));
                return Response.json({
                    job: {
                        id: job.id,
                        status: "SUCCESS",
                        credits: 1.5,
                        successInfo: {
                            images,
                            imageExifMetaMap: Object.fromEntries(
                                images.map((image, i) => [image.id, { meta: { Seed: `${1000 + i}` } }]),
                            ),
                        },
                    },
                });
            },
            "/images/a.jpg": () => new Response(jpeg, { headers: { "content-type": "image/jpeg" } }),
            "/images/b.png": () => new Response(PNG, { headers: { "content-type": "image/png" } }),
        },
    });

    const tams = createTams({ endpoint: server.url.href, apiKey: "test-key", defaultModel: "1" });
    if (!tams) throw new Error("unreachable: a key was given");
    return {
        tams,
        submitted,
        release: () => {
            released = true;
        },
        stop: () => server.stop(true),
    };
}
