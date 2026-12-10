// Tensor.Art's API (TAMS), as the user's previous MCP server used it (md-mcp's src/tams.ts):
// submit a job of stages, poll it, download its images. The key stays on the server.

/** A Tensor.Art refusal or failure, worded for the model. */
export class TamsError extends Error {}

export interface TamsImage {
    id: string;
    url: string;
    meta: { image: { width: number; height: number } };
}

export interface TamsJob {
    id: string;
    status: string;
    credits?: number;
    failedInfo?: { reason?: string; code?: string };
    successInfo?: {
        images: TamsImage[];
        imageExifMetaMap?: Record<string, { meta: { Seed?: string } }>;
    };
}

/** Upscalers TAMS accepts for `hrUpscaler`. */
export const UPSCALERS = [
    "4x-UltraSharp",
    "4x_foolhardy_Remacri",
    "4x-AnimeSharp",
    "R-ESRGAN 4x+",
    "R-ESRGAN 4x+ Anime6B",
    "ESRGAN_4x",
    "4x_NMKD-Siax_200k",
    "4x_NMKD-Superscale-SP_178000_G",
    "8x_NMKD-Superscale_150000_G",
    "SwinIR_4x",
    "Lanczos",
    "Nearest",
    "Latent",
    "Latent (antialiased)",
    "Latent (bicubic)",
    "Latent (bicubic antialiased)",
    "Latent (nearest)",
    "Latent (nearest-exact)",
] as const;

/** The largest picture TAMS's upscale stage gives, in pixels. */
export const MAX_UPSCALED_PIXELS = 8_294_400;

/** A LoRA or textual inversion embedding, by Tensor.Art model id. */
export interface WeightedModel {
    model: string;
    weight: number;
}

export interface UpscaleParams {
    upscaler: (typeof UPSCALERS)[number];
    scale: number;
    steps: number;
    denoisingStrength: number;
}

/** What one call asks of TAMS. */
export interface GenerateParams {
    prompt: string;
    negativePrompt: string;
    model: string;
    seed: number;
    steps: number;
    cfgScale: number;
    sampler: string;
    width: number;
    height: number;
    clipSkip: number;
    count: number;
    loras: WeightedModel[];
    embeddings: WeightedModel[];
    upscale: UpscaleParams | null;
}

export interface Tams {
    submit(params: GenerateParams): Promise<TamsJob>;
    get(jobId: string): Promise<TamsJob>;
    /** A finished image's bytes, as TAMS serves them (its URLs expire). */
    download(image: TamsImage): Promise<Uint8Array>;
    /** The checkpoint used when a call names none. */
    defaultModel: string;
}

export interface TamsOptions {
    /** Default: TAMS_ENDPOINT, else https://ap-east-1.tensorart.cloud. */
    endpoint?: string;
    /** Default: TAMS_API_KEY. */
    apiKey?: string;
    /** Default: TAMS_DEFAULT_MODEL, else 1058816613198859946 (the user's choice, 2026-12-10). */
    defaultModel?: string;
}

const FINISHED = new Set(["SUCCESS", "FAILED", "CANCELED", "CANCELLED"]);

/** Whether a job is over, well or not. */
export function isFinished(job: TamsJob): boolean {
    return FINISHED.has(job.status);
}

/** The seed TAMS reports for one image of a job, if it does. */
export function imageSeed(job: TamsJob, image: TamsImage): string | null {
    return job.successInfo?.imageExifMetaMap?.[image.id]?.meta.Seed ?? null;
}

/** Why a finished job has no images, for the model. */
export function failureText(job: TamsJob): string {
    const reason = job.failedInfo?.reason ?? job.failedInfo?.code;
    return `Tensor.Art ended the job ${job.status.toLowerCase()}${reason ? `: ${reason}` : ""}`;
}

/** TAMS's API with the server's key; null when TAMS_API_KEY is not set (and no key is given). */
export function createTams(options: TamsOptions = {}): Tams | null {
    const apiKey = options.apiKey ?? process.env.TAMS_API_KEY;
    if (!apiKey) return null;
    const endpoint = (options.endpoint ?? process.env.TAMS_ENDPOINT ?? "https://ap-east-1.tensorart.cloud").replace(
        /\/$/,
        "",
    );

    async function call(path: string, init: RequestInit = {}): Promise<TamsJob> {
        const response = await fetch(`${endpoint}${path}`, {
            ...init,
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        });
        const body = await response.text();
        if (!response.ok) {
            throw new TamsError(`Tensor.Art answered ${response.status}: ${body}`);
        }
        return (JSON.parse(body) as { job: TamsJob }).job;
    }

    return {
        defaultModel: options.defaultModel ?? process.env.TAMS_DEFAULT_MODEL ?? "1058816613198859946",
        submit(p) {
            const stages: object[] = [
                { type: "INPUT_INITIALIZE", inputInitialize: { seed: p.seed, count: p.count } },
                {
                    type: "DEFAULT",
                    diffusion: {
                        sdModel: p.model,
                        sdVae: "Automatic",
                        sampler: p.sampler,
                        steps: p.steps,
                        cfgScale: p.cfgScale,
                        clipSkip: p.clipSkip,
                        width: p.width,
                        height: p.height,
                        prompts: [{ text: p.prompt }],
                        negativePrompts: [{ text: p.negativePrompt }],
                        ...(p.loras.length > 0 && {
                            lora: { items: p.loras.map((lora) => ({ loraModel: lora.model, weight: lora.weight })) },
                        }),
                        ...(p.embeddings.length > 0 && {
                            embedding: { items: p.embeddings.map((e) => ({ model: e.model, weight: e.weight })) },
                        }),
                    },
                },
            ];
            if (p.upscale) {
                const pixels = Math.round(p.width * p.upscale.scale) * Math.round(p.height * p.upscale.scale);
                if (pixels > MAX_UPSCALED_PIXELS) {
                    throw new TamsError(
                        `Upscaling ${p.width}x${p.height} by ${p.upscale.scale} gives ${pixels} pixels; Tensor.Art allows at most ${MAX_UPSCALED_PIXELS}. Use a smaller scale.`,
                    );
                }
                stages.push({
                    type: "IMAGE_TO_UPSCALER",
                    imageToUpscaler: {
                        hrUpscaler: p.upscale.upscaler,
                        hrScale: p.upscale.scale,
                        hrSecondPassSteps: p.upscale.steps,
                        denoisingStrength: p.upscale.denoisingStrength,
                    },
                });
            }
            const body = JSON.stringify({ requestId: crypto.randomUUID(), stages });
            return call("/v1/jobs", { method: "POST", body });
        },
        get(jobId) {
            return call(`/v1/jobs/${encodeURIComponent(jobId)}`);
        },
        async download(image) {
            const response = await fetch(image.url);
            if (!response.ok) {
                throw new TamsError(
                    `Could not download image ${image.id} (${response.status}); its URL may have expired`,
                );
            }
            return new Uint8Array(await response.arrayBuffer());
        },
    };
}
