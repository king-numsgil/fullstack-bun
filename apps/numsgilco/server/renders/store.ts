// Image generation's rows and files: a call (`generations`) and its renders
// (`generation_images`), whose PNG and thumbnail are on the public bucket under renders/.
// Everything here is its maker's: another user's call or render is NOT_FOUND.
import type { SQL } from "bun";
import { RpcError } from "@numsgil/framework/errors";
import type { Storage } from "../storage.ts";
import { ulid, type Ulid } from "../ulid.ts";
import type { GenerateParams } from "./tams.ts";

/** A render, as the Gallery and the tools show it. */
export interface Render {
    id: Ulid;
    generationId: Ulid;
    position: number;
    url: string;
    thumbUrl: string;
    width: number;
    height: number;
    size: number;
    seed: string | null;
}

/** A call and what it asked for. */
export interface Generation {
    id: Ulid;
    userId: number;
    clientHost: string | null;
    prompt: string;
    negativePrompt: string;
    model: string;
    params: Omit<GenerateParams, "prompt" | "negativePrompt" | "model">;
    status: "working" | "done";
    tamsJobId: string | null;
    credits: number | null;
    createdAt: Date;
    finishedAt: Date | null;
}

/** A finished render, ready to keep. */
export interface NewRender {
    png: Uint8Array;
    thumb: Uint8Array;
    width: number;
    height: number;
    seed: string | null;
}

/** A call with the renders it still has. */
export type CallWithRenders = Generation & { renders: Render[] };

/**
 * A call as the Gallery's grid lists it: no prompt or settings (`getCall` has them, for the
 * info panel), so a page of them stays small.
 */
export interface GalleryCall {
    id: Ulid;
    clientHost: string | null;
    createdAt: Date;
    /** The prompt's first characters: the picture's alt text. */
    title: string;
    renders: Render[];
}

/** How much of the prompt a GalleryCall's title keeps. */
const TITLE_CHARS = 80;

/** Which calls `list` gives. */
export interface ListFilter {
    /** Found in the prompt, the negative prompt or the model, ignoring case. */
    text?: string | undefined;
    /** A UTC day, month or year: YYYY-MM-DD, YYYY-MM or YYYY. */
    date?: string | undefined;
    /** The client's host, or "" for calls made in no grant. */
    client?: string | undefined;
    /** Only calls older than this one (by id: ULIDs sort by time), for the next page. */
    before?: string | undefined;
    /** Only calls newer than this one: those made since a page was listed. */
    after?: string | undefined;
    limit: number;
}

/** The SQL condition of a filter, on `generations g` (`before` and `after` included). */
function filtered(db: SQL, userId: number, filter: Omit<ListFilter, "limit">) {
    const conditions = [db`g.user_id = ${userId}`, db`g.status = 'done'`];
    if (filter.text)
        conditions.push(
            db`(g.prompt || ' ' || g.negative_prompt || ' ' || g.model) ilike ${`%${escapeLike(filter.text)}%`}`,
        );
    if (filter.date)
        conditions.push(db`to_char(g.created_at at time zone 'UTC', 'YYYY-MM-DD') like ${`${filter.date}%`}`);
    if (filter.client !== undefined) {
        conditions.push(filter.client === "" ? db`g.client_host is null` : db`g.client_host = ${filter.client}`);
    }
    if (filter.before) conditions.push(db`g.id < ${filter.before}`);
    if (filter.after) conditions.push(db`g.id > ${filter.after}`);
    conditions.push(db`exists (select 1 from generation_images i where i.generation_id = g.id)`);
    return conditions.reduce((all, condition) => db`${all} and ${condition}`);
}

/**
 * The Gallery's filters, each with how many renders it holds. Months are counted per client
 * (`client` as in `clients`), so the sidebar can show the months of the client chosen.
 */
export interface Facets {
    clients: { client: string; renders: number }[];
    months: { month: string; client: string; renders: number }[];
}

/** `text` as a literal in a LIKE pattern. */
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Where a render's files go: no user id, so two shared links do not tell they are one person's. */
export const renderKeys = (id: Ulid) => ({ png: `renders/${id}.png`, thumb: `renders/${id}.thumb.webp` });

const GENERATION = (db: SQL) => db`
    id, user_id as "userId", client_host as "clientHost", prompt, negative_prompt as "negativePrompt",
    model, params, status, tams_job_id as "tamsJobId", credits::float8 as credits,
    created_at as "createdAt", finished_at as "finishedAt"`;

const RENDER = (db: SQL) => db`
    id, generation_id as "generationId", position, url, thumb_url as "thumbUrl", width, height, size, seed`;

export const renderStore = {
    /** A new call, working, before TAMS has it. */
    async create(db: SQL, userId: number, clientHost: string | null, params: GenerateParams): Promise<Ulid> {
        const id = ulid();
        const { prompt, negativePrompt, model, ...rest } = params;
        await db`
            insert into generations (id, user_id, client_host, prompt, negative_prompt, model, params)
            values (${id}, ${userId}, ${clientHost}, ${prompt}, ${negativePrompt}, ${model},
                ${JSON.stringify(rest)}::text::jsonb)`;
        return id;
    },

    /** TAMS took the call as this job. */
    async setJob(db: SQL, id: Ulid, jobId: string): Promise<void> {
        await db`update generations set tams_job_id = ${jobId} where id = ${id}`;
    },

    /** A call by id, whoever made it (the job runner's view). */
    async byId(db: SQL, id: Ulid): Promise<Generation | null> {
        const [row] = await db<Generation[]>`select ${GENERATION(db)} from generations where id = ${id}`;
        return row ?? null;
    },

    /** The caller's call, or NOT_FOUND. */
    async get(db: SQL, userId: number, id: Ulid): Promise<Generation> {
        const [row] = await db<Generation[]>`
            select ${GENERATION(db)} from generations where id = ${id} and user_id = ${userId}`;
        if (!row) throw new RpcError("NOT_FOUND", `No call ${id}`);
        return row;
    },

    /** Calls a previous process left working: those TAMS has resume, the others are dropped. */
    async leftovers(db: SQL): Promise<Generation[]> {
        await db`delete from generations where status = 'working' and tams_job_id is null`;
        return db<Generation[]>`select ${GENERATION(db)} from generations where status = 'working'`;
    },

    /**
     * Keeps a finished call's renders: files first, then the rows, and the call is done. A
     * call deleted meanwhile (by its maker) keeps nothing: its files are removed again.
     */
    async finish(db: SQL, storage: Storage, id: Ulid, credits: number | null, renders: NewRender[]): Promise<Render[]> {
        const made = renders.map((render, position) => ({ ...render, position, id: ulid() }));
        for (const render of made) {
            const keys = renderKeys(render.id);
            await storage.put(keys.png, render.png, { public: true });
            await storage.put(keys.thumb, render.thumb, { public: true });
        }
        try {
            return await db.begin(async (tx) => {
                const [call] = await tx<{ id: string }[]>`
                    update generations set status = 'done', credits = ${credits}, finished_at = now()
                    where id = ${id} and status = 'working' returning id`;
                if (!call) throw new RpcError("NOT_FOUND", `The call ${id} was deleted while it ran`);
                const rows: Render[] = [];
                for (const render of made) {
                    const keys = renderKeys(render.id);
                    const [row] = await tx<Render[]>`
                        insert into generation_images
                            (id, generation_id, position, key, url, thumb_key, thumb_url, width, height, size, seed)
                        values (${render.id}, ${id}, ${render.position}, ${keys.png}, ${storage.publicUrl(keys.png)},
                            ${keys.thumb}, ${storage.publicUrl(keys.thumb)}, ${render.width}, ${render.height},
                            ${render.png.byteLength}, ${render.seed})
                        returning ${RENDER(tx)}`;
                    if (row) rows.push(row);
                }
                return rows;
            });
        } catch (error) {
            for (const render of made) {
                const keys = renderKeys(render.id);
                await storage.remove(keys.png).catch(() => undefined);
                await storage.remove(keys.thumb).catch(() => undefined);
            }
            throw error;
        }
    },

    /** Drops a call that failed: only working and finished calls are kept. */
    async drop(db: SQL, id: Ulid): Promise<void> {
        await db`delete from generations where id = ${id} and status = 'working'`;
    },

    /** The host of the OAuth client a session is a grant of (claude.ai); null for a browser's. */
    async clientHostOf(db: SQL, sessionId: string | null): Promise<string | null> {
        if (!sessionId) return null;
        const [row] = await db<{ host: string | null }[]>`
            select client_host as host from sessions where id = ${sessionId} and kind = 'oauth'`;
        return row?.host ?? null;
    },

    /**
     * The caller's finished calls with their renders, newest first: those with renders left,
     * matching every filter given. `client` is a host, or "" for calls made in no grant.
     * `total` counts every match, `older` those past this page.
     */
    async list(
        db: SQL,
        userId: number,
        filter: ListFilter,
    ): Promise<{ total: number; older: number; calls: CallWithRenders[] }> {
        // The total counts every match; the page starts after `before`.
        const where = filtered(db, userId, { ...filter, before: undefined, after: undefined });
        const [count] = await db<{ n: number }[]>`select count(*)::int as n from generations g where ${where}`;
        const page = filtered(db, userId, filter);
        const calls = await db<Generation[]>`
            select ${GENERATION(db)} from generations g where ${page} order by g.id desc limit ${filter.limit}`;
        const last = calls.at(-1);
        const [rest] =
            last && calls.length === filter.limit
                ? await db<{ n: number }[]>`
                    select count(*)::int as n from generations g where ${where} and g.id < ${last.id}`
                : [{ n: 0 }];
        const ids = calls.map((call) => call.id);
        const renders =
            ids.length === 0
                ? []
                : await db<Render[]>`
                    select ${RENDER(db)} from generation_images where generation_id in ${db(ids)}
                    order by generation_id, position`;
        return {
            total: count?.n ?? 0,
            older: rest?.n ?? 0,
            calls: calls.map((call) => ({ ...call, renders: renders.filter((r) => r.generationId === call.id) })),
        };
    },

    /**
     * A page of the Gallery's grid: the caller's calls matching `filter`, newest first, as
     * GalleryCalls. `total` counts every match, whatever `before` and `after` say.
     */
    async gallery(db: SQL, userId: number, filter: ListFilter): Promise<{ total: number; calls: GalleryCall[] }> {
        const where = filtered(db, userId, { ...filter, before: undefined, after: undefined });
        const [count] = await db<{ n: number }[]>`select count(*)::int as n from generations g where ${where}`;
        const calls = await db<Omit<GalleryCall, "renders">[]>`
            select g.id, g.client_host as "clientHost", g.created_at as "createdAt",
                left(g.prompt, ${TITLE_CHARS}) as title
            from generations g where ${filtered(db, userId, filter)} order by g.id desc limit ${filter.limit}`;
        const ids = calls.map((call) => call.id);
        const renders =
            ids.length === 0
                ? []
                : await db<Render[]>`
                    select ${RENDER(db)} from generation_images where generation_id in ${db(ids)}
                    order by generation_id, position`;
        return {
            total: count?.n ?? 0,
            calls: calls.map((call) => ({ ...call, renders: renders.filter((r) => r.generationId === call.id) })),
        };
    },

    /** One of the caller's calls with its renders (the Gallery's info panel), or NOT_FOUND. */
    async callWithRenders(db: SQL, userId: number, id: Ulid): Promise<CallWithRenders> {
        const call = await renderStore.get(db, userId, id);
        return { ...call, renders: await renderStore.renders(db, id) };
    },

    /** What the Gallery's sidebar filters by: the caller's clients and months, with counts of renders. */
    async facets(db: SQL, userId: number): Promise<Facets> {
        const clients = await db<{ client: string; renders: number }[]>`
            select coalesce(g.client_host, '') as client, count(*)::int as renders
            from generations g join generation_images i on i.generation_id = g.id
            where g.user_id = ${userId} group by 1 order by 2 desc, 1`;
        const months = await db<{ month: string; client: string; renders: number }[]>`
            select to_char(g.created_at at time zone 'UTC', 'YYYY-MM') as month,
                coalesce(g.client_host, '') as client, count(*)::int as renders
            from generations g join generation_images i on i.generation_id = g.id
            where g.user_id = ${userId} group by 1, 2 order by 1 desc, 2`;
        return { clients, months };
    },

    /** One of the caller's renders and the call that made it, or NOT_FOUND. */
    async render(db: SQL, userId: number, id: Ulid): Promise<{ call: Generation; render: Render }> {
        const [render] = await db<Render[]>`
            select ${RENDER(db)} from generation_images i
            where i.id = ${id} and exists (
                select 1 from generations g where g.id = i.generation_id and g.user_id = ${userId})`;
        if (!render) throw new RpcError("NOT_FOUND", `No render ${id}`);
        return { call: await renderStore.get(db, userId, render.generationId), render };
    },

    /** A call's renders, in order. */
    async renders(db: SQL, generationId: Ulid): Promise<Render[]> {
        return db<Render[]>`
            select ${RENDER(db)} from generation_images where generation_id = ${generationId} order by position`;
    },

    /** Deletes the caller's call, its renders and their files. */
    async removeCall(db: SQL, storage: Storage | null, userId: number, id: Ulid): Promise<void> {
        await db.begin(async (tx) => {
            const [call] = await tx<{ id: string }[]>`
                select id from generations where id = ${id} and user_id = ${userId} for update`;
            if (!call) throw new RpcError("NOT_FOUND", `No call ${id}`);
            const stored = await tx<{ key: string; thumbKey: string }[]>`
                select key, thumb_key as "thumbKey" from generation_images where generation_id = ${id}`;
            if (stored.length > 0 && !storage) {
                throw new RpcError("INTERNAL", "This server cannot reach the stored files, so it cannot delete them");
            }
            await tx`delete from generations where id = ${id}`;
            for (const file of stored) {
                await storage!.remove(file.key);
                await storage!.remove(file.thumbKey);
            }
        });
    },

    /** Deletes one of the caller's renders and its files; its call stays. */
    async removeRender(db: SQL, storage: Storage | null, userId: number, id: Ulid): Promise<void> {
        await db.begin(async (tx) => {
            const [render] = await tx<{ key: string; thumbKey: string }[]>`
                select i.key, i.thumb_key as "thumbKey"
                from generation_images i join generations g on g.id = i.generation_id
                where i.id = ${id} and g.user_id = ${userId}
                for update of i`;
            if (!render) throw new RpcError("NOT_FOUND", `No render ${id}`);
            if (!storage) {
                throw new RpcError("INTERNAL", "This server cannot reach the stored files, so it cannot delete them");
            }
            await tx`delete from generation_images where id = ${id}`;
            await storage.remove(render.key);
            await storage.remove(render.thumbKey);
        });
    },
};
