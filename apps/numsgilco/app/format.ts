/** A day as people write it: "2 Dec 2026". Unambiguous, unlike 12/2/2026. */
export function formatDate(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** A time of day: "14:05". */
export function formatTime(date: Date): string {
    return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** A day and a time: "2 Dec 2026, 14:05". */
export function formatDateTime(date: Date): string {
    return date.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}
