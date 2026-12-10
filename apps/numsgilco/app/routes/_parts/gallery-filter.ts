import { location } from "@/app/router.ts";

/** What the Gallery shows: every render, or a client's (by host; "" for the app's own), or a month's. */
export interface GalleryFilter {
    client?: string;
    /** YYYY-MM, in UTC. */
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

/** The Gallery's address for a filter. */
export function galleryHref(filter: GalleryFilter): `/gallery` | `/gallery?${string}` {
    const params = new URLSearchParams();
    if (filter.client !== undefined) params.set("client", filter.client);
    if (filter.month !== undefined) params.set("month", filter.month);
    const query = params.toString();
    return query ? `/gallery?${query}` : "/gallery";
}

/** Whether two filters are the same. */
export const sameFilter = (a: GalleryFilter, b: GalleryFilter): boolean => a.client === b.client && a.month === b.month;
