import { location } from "@/app/router.ts";
import type { Facets } from "@/server/renders/store.ts";

/**
 * The client the Gallery opens on (the user's choice, 2026-12-10): renders from elsewhere
 * (another client, older imports) can be ones not to show by surprise.
 */
export const DEFAULT_CLIENT = "claude.ai";

/** Every client, in the address: `?client=*`. */
export const ALL_CLIENTS = "*";

/**
 * What the Gallery's address asks for: a client (by host; "" for calls made in no grant,
 * shown as numsgil.co; ALL_CLIENTS for every one), none for the default, and a month.
 */
export interface GalleryFilter {
    client?: string;
    /** YYYY-MM, in UTC. */
    month?: string;
}

/** What the Gallery shows: one client's renders (null for every client's), of one month or all. */
export interface ShownFilter {
    client: string | null;
    month?: string;
}

/**
 * The Gallery's filter, from its address (`/gallery?client=claude.ai&month=2026-12`): the
 * sidebar links to them, the page lists by them, and Back and a reload keep them.
 */
export function galleryFilter(): GalleryFilter {
    const params = new URLSearchParams(location().search);
    const client = params.get("client");
    const month = params.get("month");
    return {
        ...(client === null ? {} : { client }),
        ...(month !== null && /^\d{4}-\d{2}$/.test(month) ? { month } : {}),
    };
}

/**
 * What a filter shows: without a client, DEFAULT_CLIENT when the caller has renders from it,
 * else every client (so a Gallery without any never opens empty).
 */
export function shownFilter(filter: GalleryFilter, facets: Facets): ShownFilter {
    const month = filter.month === undefined ? {} : { month: filter.month };
    if (filter.client === ALL_CLIENTS) return { client: null, ...month };
    if (filter.client !== undefined) return { client: filter.client, ...month };
    const known = facets.clients.some((entry) => entry.client === DEFAULT_CLIENT);
    return { client: known ? DEFAULT_CLIENT : null, ...month };
}

/** The Gallery's address for what to show (the client always written, so a link says what it shows). */
export function galleryHref(filter: ShownFilter): `/gallery?${string}` {
    const params = new URLSearchParams();
    params.set("client", filter.client ?? ALL_CLIENTS);
    if (filter.month !== undefined) params.set("month", filter.month);
    return `/gallery?${params.toString()}`;
}

/** Whether two filters show the same. */
export const sameFilter = (a: ShownFilter, b: ShownFilter): boolean => a.client === b.client && a.month === b.month;
