// Feat search and detail, ported from the Worker (worker/routes/feats.ts there).
import type { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { ExtraSection, FeatMythic, SourceRef } from "./codex.ts";
import { type ProseSection, proseSections } from "./prose.ts";

/** The search's input: every filter is optional, and filters combine with AND. */
export const featSearchInput = z.object({
    name: z.string().trim().max(100).optional().describe("Part of the feat's name, any case"),
    types: z
        .array(z.string().max(60))
        .max(30)
        .default([])
        .describe("Feat types (Combat, Metamagic...), any of which matches"),
    maxBab: z
        .number()
        .int()
        .min(0)
        .max(20)
        .optional()
        .describe("Only feats whose required base attack bonus is at most this"),
    maxCasterLevel: z
        .number()
        .int()
        .min(0)
        .max(20)
        .optional()
        .describe("Only feats whose required caster level is at most this"),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
});
export type FeatSearch = z.output<typeof featSearchInput>;

export interface FeatListItem {
    id: string;
    name: string;
    types: string[];
    prerequisites: string | null;
    benefit: string;
    source: string;
    multiples: boolean;
    minBab: number | null;
    minCasterLevel: number | null;
}

export interface FeatDetail extends FeatListItem {
    link: string | null;
    pfsLegal: boolean;
    description: string;
    normal: string | null;
    special: string | null;
    goal: string | null;
    completionBenefit: string | null;
    combatTrick: string | null;
    mythic: FeatMythic | null;
    extra: ExtraSection[];
    sources: SourceRef[];
    /** The feats it requires; `note` is the parameter ("Acrobatics" for Skill Focus). */
    requires: { id: string; name: string; types: string[]; note: string | null }[];
    /** The feats that require it. */
    requiredBy: { id: string; name: string; types: string[] }[];
    /** Its text as HTML for the page, in the old app's order: Prerequisites... Mythic. */
    prose: ProseSection[];
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/** The search's filters, each starting with `and`, as one fragment (an empty list is not one). */
function filters(db: SQL, search: FeatSearch): SQL.Query<unknown> {
    const list = filterList(db, search);
    return list.length > 0 ? db`${list}` : db``;
}

function filterList(db: SQL, search: FeatSearch): SQL.Query<unknown>[] {
    const list: SQL.Query<unknown>[] = [];
    if (search.name) {
        list.push(db`and name ilike ${`%${escapeLike(search.name)}%`}`);
    }
    if (search.types.length > 0) {
        list.push(db`and types && ${db.array(search.types, "TEXT")}`);
    }
    if (search.maxBab !== undefined) {
        list.push(db`and (min_bab is null or min_bab <= ${search.maxBab})`);
    }
    if (search.maxCasterLevel !== undefined) {
        list.push(db`and (min_caster_level is null or min_caster_level <= ${search.maxCasterLevel})`);
    }
    return list;
}

const LIST_COLUMNS = (db: SQL) => db`id, name, types, prerequisites, benefit, source, multiples,
    min_bab as "minBab", min_caster_level as "minCasterLevel"`;

interface FeatRow extends FeatListItem {
    link: string | null;
    pfsLegal: boolean;
    description: string;
    normal: string | null;
    special: string | null;
    goal: string | null;
    completionBenefit: string | null;
    combatTrick: string | null;
    mythic: FeatMythic | null;
    extra: ExtraSection[];
    sources: SourceRef[];
}

export const feats = {
    /** A page of the feats matching `search`, by name, and how many match in all. */
    async search(db: SQL, search: FeatSearch): Promise<{ data: FeatListItem[]; total: number }> {
        const [[count], data] = await Promise.all([
            db<{ total: number }[]>`select count(*)::int as total from feats where true ${filters(db, search)}`,
            db<FeatListItem[]>`
                select ${LIST_COLUMNS(db)} from feats where true ${filters(db, search)}
                order by name, id limit ${search.limit} offset ${search.offset}`,
        ]);
        return { data: [...data], total: count?.total ?? 0 };
    },

    /** A feat with what it requires and what requires it. NOT_FOUND when there is no such feat. */
    async get(db: SQL, id: string): Promise<FeatDetail> {
        const [[feat], requires, requiredBy] = await Promise.all([
            db<FeatRow[]>`
                select ${LIST_COLUMNS(db)}, link, pfs_legal as "pfsLegal", description, normal, special, goal,
                    completion_benefit as "completionBenefit", combat_trick as "combatTrick", mythic, extra, sources
                from feats where id = ${id}`,
            db<FeatDetail["requires"]>`
                select feats.id, feats.name, feats.types, x.note from feat_prerequisites x
                join feats on feats.id = x.required_feat_id
                where x.feat_id = ${id} order by feats.name`,
            db<FeatDetail["requiredBy"]>`
                select feats.id, feats.name, feats.types from feat_prerequisites x
                join feats on feats.id = x.feat_id
                where x.required_feat_id = ${id} order by feats.name`,
        ]);
        if (!feat) {
            throw new RpcError("NOT_FOUND", `No feat ${id}`);
        }
        const prose = proseSections(featText(feat));
        return { ...feat, requires: [...requires], requiredBy: [...requiredBy], prose };
    },
};

/** A feat's text as the codex writes it (Markdown), in the old app's order: Prerequisites... Mythic. */
export function featText(
    feat: Pick<
        FeatDetail,
        | "prerequisites"
        | "benefit"
        | "normal"
        | "special"
        | "extra"
        | "goal"
        | "completionBenefit"
        | "combatTrick"
        | "mythic"
    >,
): [label: string | null, text: string | null | undefined][] {
    return [
        ["Prerequisites", feat.prerequisites],
        ["Benefit", feat.benefit],
        ["Normal", feat.normal],
        ["Special", feat.special],
        ...feat.extra.map((section): [string, string] => [section.label, section.value]),
        ["Goal", feat.goal],
        ["Completion benefit", feat.completionBenefit],
        ["Combat trick", feat.combatTrick],
        ["Mythic prerequisites", feat.mythic?.prerequisites],
        [feat.mythic?.name ?? "Mythic", feat.mythic?.benefit],
        ["Mythic special", feat.mythic?.special],
    ];
}
