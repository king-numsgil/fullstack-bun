/** A day as people write it: "2 Dec 2026". Unambiguous, unlike 12/2/2026. */
export function formatDate(date: Date): string {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
