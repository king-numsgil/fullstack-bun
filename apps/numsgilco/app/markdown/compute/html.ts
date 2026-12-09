// Escaping what a note's author wrote, for HTML built as text (outputs.ts, the server's
// constructs). Shared: the server renders a page with it, the browser will recompute one.

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}
