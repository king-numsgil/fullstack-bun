// A fake Tensor.Art for tests: jobs finish on the second look, serving gradient images. A
// prompt containing REFUSE is refused at submission, FAIL ends its job FAILED, HOLD keeps it
// running until `release()`. Its first image is a JPEG (the server keeps PNGs), the others PNGs.
import { writePng } from "../server/renders/png.ts";
import { createTams, type Tams } from "../server/renders/tams.ts";

/** Every render's size: portrait, larger than a thumbnail and a preview. */
export const RENDER_SIZE = { width: 1200, height: 1800 };

/** An RGB PNG whose red grows left to right and green top to bottom: a tile shows where it was cut. */
export function pngOf(width: number, height: number): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 3;
            data[at] = Math.round((x / (width - 1)) * 255);
            data[at + 1] = Math.round((y / (height - 1)) * 255);
            data[at + 2] = 64;
        }
    }
    return writePng({ width, height, colorType: 2, channels: 3, data });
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
