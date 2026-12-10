// The server owns every call: once TAMS has the job, this process follows it to the end and
// keeps its renders, whatever happens to the request that started it (a client hanging up,
// a call answered at its time limit). A restart picks up the calls left working (`resume`).
// A call that fails is deleted; why it failed stays in memory for an hour, for `get_job`.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { Storage } from "../storage.ts";
import type { Ulid } from "../ulid.ts";
import { asPng, sizeOf, thumbnail } from "./images.ts";
import { renderKeys, renderStore, type Generation, type Render } from "./store.ts";
import { failureText, imageSeed, isFinished, TamsError, type GenerateParams, type Tams } from "./tams.ts";

/** How a call ended: its renders and their PNGs (for previews), or why it failed. */
export type Outcome = { ok: true; renders: Render[]; pngs: Uint8Array[] } | { ok: false; error: string };

export interface RendersOptions {
    db: SQL;
    storage: Storage;
    tams: Tams;
    /** A user's renders changed (a call finished): their Gallery refetches. */
    onChange?: (userId: number) => void;
    /** Between two looks at a job. Default 3 s; tests make it short. */
    pollMs?: number;
    /** A job still unfinished after this long fails. Default 30 minutes. */
    giveUpMs?: number;
}

export type Renders = ReturnType<typeof createRenders>;

/** How long a failure's reason is kept for `get_job`. */
const FAILURE_KEPT_MS = 60 * 60 * 1000;

export function createRenders(options: RendersOptions) {
    const { db, storage, tams } = options;
    const pollMs = options.pollMs ?? 3000;
    const giveUpMs = options.giveUpMs ?? 30 * 60 * 1000;
    /** The calls this process follows, by id. */
    const following = new Map<Ulid, Promise<Outcome>>();
    /** Why recent calls failed (they are deleted), by id. */
    const failures = new Map<Ulid, { error: string; until: number }>();

    function rememberFailure(id: Ulid, error: string): void {
        const now = Date.now();
        for (const [key, failure] of failures) if (failure.until < now) failures.delete(key);
        failures.set(id, { error, until: now + FAILURE_KEPT_MS });
    }

    /** Polls the call's job to its end, then keeps its renders, or drops the call. Never rejects. */
    async function run(call: Generation): Promise<Outcome> {
        try {
            const jobId = call.tamsJobId;
            if (!jobId) throw new TamsError("The call never reached Tensor.Art");
            const deadline = Date.now() + giveUpMs;
            let job = await tams.get(jobId);
            while (!isFinished(job)) {
                if (Date.now() > deadline) throw new TamsError("Tensor.Art did not finish the job in 30 minutes");
                await Bun.sleep(pollMs);
                job = await tams.get(jobId);
            }
            const images = job.successInfo?.images ?? [];
            if (job.status !== "SUCCESS" || images.length === 0) throw new TamsError(failureText(job));
            const pngs: Uint8Array[] = [];
            const made = [];
            for (const image of images) {
                const png = await asPng(await tams.download(image));
                pngs.push(png);
                made.push({ png, thumb: await thumbnail(png), ...(await sizeOf(png)), seed: imageSeed(job, image) });
            }
            const renders = await renderStore.finish(db, storage, call.id, job.credits ?? null, made);
            options.onChange?.(call.userId);
            return { ok: true, renders, pngs };
        } catch (error) {
            const message =
                error instanceof TamsError || error instanceof RpcError
                    ? error.message
                    : "The render failed on the server";
            if (!(error instanceof TamsError || error instanceof RpcError)) {
                console.error(`Render ${call.id} failed:`, error);
            }
            await renderStore.drop(db, call.id).catch(() => undefined);
            rememberFailure(call.id, message);
            return { ok: false, error: message };
        }
    }

    /** Follows a call, once per process. */
    function follow(call: Generation): Promise<Outcome> {
        let outcome = following.get(call.id);
        if (!outcome) {
            outcome = run(call).finally(() => following.delete(call.id));
            following.set(call.id, outcome);
        }
        return outcome;
    }

    return {
        /** The checkpoint a call that names none uses. */
        defaultModel: tams.defaultModel,

        /**
         * Starts a call: its row, then the job at TAMS (a refusal deletes the call and throws,
         * worded for the model). Resolves with the call's id once TAMS has it; the rest goes
         * on here, followed by `outcome`.
         */
        async start(userId: number, clientHost: string | null, params: GenerateParams): Promise<Ulid> {
            const id = await renderStore.create(db, userId, clientHost, params);
            try {
                const job = await tams.submit(params);
                await renderStore.setJob(db, id, job.id);
                const call = await renderStore.byId(db, id);
                if (call) void follow(call);
                return id;
            } catch (error) {
                await renderStore.drop(db, id).catch(() => undefined);
                if (error instanceof TamsError) throw new RpcError("INVALID_INPUT", error.message);
                throw error;
            }
        },

        /**
         * How the caller's call ended, waiting at most `waitMs` for one still running (null
         * then). A failed call is NOT_FOUND once its reason is forgotten.
         */
        async outcome(userId: number, id: Ulid, waitMs: number): Promise<Outcome | null> {
            const failure = failures.get(id);
            const call = failure ? null : await renderStore.get(db, userId, id).catch(() => null);
            if (!call) {
                if (failure) return { ok: false, error: failure.error };
                throw new RpcError("NOT_FOUND", `No call ${id} (a call that failed is deleted)`);
            }
            if (call.status === "done") {
                const renders = await renderStore.renders(db, id);
                const pngs: Uint8Array[] = [];
                for (const render of renders) {
                    const bytes = await storage.get(renderKeys(render.id).png);
                    if (bytes) pngs.push(bytes);
                }
                return { ok: true, renders, pngs };
            }
            const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs));
            return Promise.race([follow(call), timeout]);
        },

        /** Takes over the calls a previous process left working. Resolves with how many. */
        async resume(): Promise<number> {
            const calls = await renderStore.leftovers(db);
            for (const call of calls) void follow(call);
            return calls.length;
        },
    };
}
