// A list page's state is its URL's query string, as in the old app: a filtered list can be
// bookmarked, shared and reloaded. Lists are comma-separated (`?class=class:wizard,class:witch`):
// rule ids, descriptors and feat types never hold a comma.
import { location, navigate } from "@/app/router.ts";

/** The query string's parameters, read reactively. */
export const params = (): URLSearchParams => new URLSearchParams(location().search);

/** One parameter as a list. */
export const listParam = (name: string): string[] => (params().get(name) ?? "").split(",").filter(Boolean);

/** One parameter as text ("" when absent). */
export const textParam = (name: string): string => params().get(name) ?? "";

/**
 * Changes some parameters and keeps the rest, replacing the history entry (filtering is not a
 * step Back should undo one keystroke at a time). An empty value or list removes the parameter.
 */
export function setParams(changes: Record<string, string | string[]>): void {
    const next = params();
    for (const [name, value] of Object.entries(changes)) {
        const text = Array.isArray(value) ? value.join(",") : value;
        if (text) {
            next.set(name, text);
        } else {
            next.delete(name);
        }
    }
    const search = next.toString();
    // Same path, only the query changes: a pathname from the router is one of its routes.
    navigate(`${location().pathname}${search ? `?${search}` : ""}` as Parameters<typeof navigate>[0], {
        replace: true,
    });
}

/** The current query string, to carry from a list to an entry and back ("" or "?..."). */
export const currentSearch = (): string => location().search;
