// Attachments in a note (files that are not images, server/files.ts), as the renderer shows
// them. `![name](address)` alone on its line shows a text attachment as highlighted code
// and any other as a download card; anywhere else, and as a plain `[name](address)` link,
// an attachment is a download link with its size.
import type { SQL } from "bun";
import { escapeHtml } from "./blocks/types.ts";
import { highlight, parserFor } from "./highlight.ts";
import type { Ulid } from "./ulid.ts";

export interface Attachment {
    url: string;
    name: string;
    size: number;
    /** Its text, for a text file small enough to show (MAX_SHOWN_TEXT_BYTES); else null. */
    text: string | null;
}

/** The attachments a body names, by address. */
export type Attachments = ReadonlyMap<string, Attachment>;

/** The attachments of `spaceId` that `body` names (by id, as the upload sweep counts them). */
export async function loadAttachments(db: SQL, spaceId: Ulid, body: string): Promise<Attachments> {
    // An upload's address always holds "/spaces/<space id>/": no attachment without it.
    if (!body.includes(`/spaces/${spaceId}/`)) return new Map();
    const rows = await db<Attachment[]>`
        select url, name, size, text from files
        where space_id = ${spaceId} and type not like 'image/%' and strpos(${body}, id) > 0`;
    return new Map(rows.map((row) => [row.url, row]));
}

export function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const link = (file: Attachment, label: string) =>
    `<a class="attachment" href="${escapeHtml(file.url)}" download="${escapeHtml(file.name)}">${escapeHtml(label)}</a>`;

/** The size after an attachment's link. */
export const sizeNote = (file: Attachment) => ` <span class="attachment-size">(${formatSize(file.size)})</span>`;

/** An attachment on a line of its own: its text, highlighted by its name's extension, or a card. */
export function attachmentBlock(file: Attachment, label: string): string {
    const caption = `<figcaption>${link(file, label || file.name)}${sizeNote(file)}</figcaption>`;
    if (file.text === null) {
        return `<figure class="md-file">${caption}</figure>\n`;
    }
    const language = parserFor(file.name) ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "";
    const code = highlight(file.text.replace(/\r\n?/g, "\n"), file.name);
    const kind = language ? ` class="language-${escapeHtml(language)}"` : "";
    return `<figure class="md-file">${caption}<pre><code${kind}>${code}</code></pre></figure>\n`;
}

/** An attachment inside a line: a link with its size. */
export function attachmentInline(file: Attachment, label: string): string {
    return `${link(file, label || file.name)}${sizeNote(file)}`;
}
