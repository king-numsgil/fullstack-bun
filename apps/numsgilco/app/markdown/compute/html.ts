// Escaping what a note's author wrote, for HTML built as text (outputs.ts, the server's
// constructs). Shared: the server renders a page with it, the browser will recompute one.

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

/** A mistake box, in place of what a block would show. */
export function mistakeHtml(title: string, mistakes: readonly string[]): string {
    const lines = mistakes.map((mistake) => `<code>${escapeHtml(mistake)}</code>`).join("<br />");
    return `<div class="md-query-error"><p class="md-query-error-title">${escapeHtml(title)}</p>${lines}</div>\n`;
}
