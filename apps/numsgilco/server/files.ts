// Files uploaded into a space's notes: images, and attachments (any other file). They go up
// through the app (POST /uploads/<space>, the raw bytes as the body), which checks who is
// asking and what the bytes are, then stores them public: pages link to their public
// address (cdn.numsgil.co) and the app never serves them. Their links are not listed
// anywhere, which is all the privacy they need (the user's call).
//
// What a file is comes from its bytes, never from its name or the browser: an image is
// stored as one (shown in pages); anything else as text (`.txt`, text/plain), a zip, or
// bytes (`.bin`), always downloaded under its own name, never shown by the browser, so an
// HTML or SVG attachment cannot run as a page.
import type { SQL } from "bun";
import * as v from "valibot";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { requireRole } from "./policies.ts";
import type { Storage } from "./storage.ts";
import { ulid, ulidSchema, type Ulid } from "./ulid.ts";

export const fileId = ulidSchema;

/** What a file is, from its bytes. */
export type FileKind = "image" | "text" | "zip" | "file";

/** An uploaded file, as the editor gets it back. */
export interface UploadedFile {
    id: Ulid;
    url: string;
    name: string;
    kind: FileKind;
    size: number;
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
/** A text attachment up to this size keeps its text in the database, so notes can show it. */
export const MAX_SHOWN_TEXT_BYTES = 256 * 1024;

const megabytes = (bytes: number) => `${bytes / 1024 / 1024} MB`;

/** The image types accepted, recognized by their first bytes (not by what the browser claims). */
const IMAGE_TYPES: { ext: string; matches: (b: Uint8Array) => boolean }[] = [
    { ext: "png", matches: (b) => startsWith(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { ext: "jpg", matches: (b) => startsWith(b, 0, [0xff, 0xd8, 0xff]) },
    { ext: "gif", matches: (b) => startsWith(b, 0, [0x47, 0x49, 0x46, 0x38]) },
    {
        ext: "webp",
        matches: (b) => startsWith(b, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, 8, [0x57, 0x45, 0x42, 0x50]),
    },
    {
        ext: "avif",
        matches: (b) =>
            startsWith(b, 4, [0x66, 0x74, 0x79, 0x70]) &&
            ["avif", "avis"].includes(new TextDecoder().decode(b.slice(8, 12))),
    },
];

function startsWith(bytes: Uint8Array, at: number, expected: number[]): boolean {
    return expected.every((value, i) => bytes[at + i] === value);
}

/** The extension of the image these bytes are, or null. SVG is refused: it can carry script. */
export function imageExtension(bytes: Uint8Array): string | null {
    return IMAGE_TYPES.find((type) => type.matches(bytes))?.ext ?? null;
}

/** The text these bytes are, if they are UTF-8 with no NUL (which only binary files hold). */
function textOf(bytes: Uint8Array): string | null {
    try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return text.includes("\0") ? null : text;
    } catch {
        return null;
    }
}

/** What the bytes are, and the extension they are stored under (which gives their type). */
function sniff(bytes: Uint8Array): { kind: FileKind; ext: string; text: string | null } {
    const image = imageExtension(bytes);
    if (image) return { kind: "image", ext: image, text: null };
    // A zip starts with a file's header, or, when empty, with the end of its directory.
    if (startsWith(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, 0, [0x50, 0x4b, 0x05, 0x06])) {
        return { kind: "zip", ext: "zip", text: null };
    }
    const text = textOf(bytes);
    return text === null ? { kind: "file", ext: "bin", text: null } : { kind: "text", ext: "txt", text };
}

/** A name to keep: the file's name without its folder, trimmed, at most 200 characters. */
function cleanName(raw: string | null, kind: FileKind): string {
    const name = (raw ?? "").split(/[\\/]/).pop()?.trim() ?? "";
    return name === "" ? (kind === "image" ? "image" : "file") : name.slice(0, 200);
}

export const files = {
    /**
     * Stores a file in a space (owner and editors) and records it. `imagesOnly`: refuse
     * anything else (a portrait).
     */
    async upload(
        db: SQL,
        storage: Storage,
        viewer: SessionUser,
        spaceId: Ulid,
        bytes: Uint8Array,
        rawName: string | null,
        { imagesOnly = false }: { imagesOnly?: boolean } = {},
    ): Promise<UploadedFile> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        if (bytes.length === 0) {
            throw new RpcError("INVALID_INPUT", "The file is empty");
        }
        const { kind, ext, text } = sniff(bytes);
        if (imagesOnly && kind !== "image") {
            throw new RpcError("INVALID_INPUT", "Only PNG, JPEG, GIF, WebP and AVIF images can be used here");
        }
        if (kind === "image" && bytes.length > MAX_IMAGE_BYTES) {
            throw new RpcError("INVALID_INPUT", `Images can be at most ${megabytes(MAX_IMAGE_BYTES)}`);
        }
        if (bytes.length > MAX_ATTACHMENT_BYTES) {
            throw new RpcError("INVALID_INPUT", `Files can be at most ${megabytes(MAX_ATTACHMENT_BYTES)}`);
        }
        const id = ulid();
        const key = `spaces/${spaceId}/${id}.${ext}`;
        const name = cleanName(rawName, kind);
        // First: without a public address, nothing is stored.
        const url = storage.publicUrl(key);
        await storage.put(key, bytes, { public: true, download: kind === "image" ? undefined : name });
        const shown = text !== null && bytes.length <= MAX_SHOWN_TEXT_BYTES ? text : null;
        await db`
            insert into files (id, space_id, key, url, name, type, size, uploaded_by, text)
            values (${id}, ${spaceId}, ${key}, ${url}, ${name}, ${Bun.file(key).type}, ${bytes.length},
                ${viewer.id}, ${shown})`;
        return { id, url, name, kind, size: bytes.length };
    },

    /**
     * Deletes the files nothing uses (no note's portrait, no mention of the file's id in a
     * note's body or properties or a space's description, in any space, nor in any version
     * of a note, trashed ones included: see compacting a history) once they are more
     * than a day old, so an upload not saved yet is left alone. The `files` rows decide what
     * exists, never a listing of the bucket: dev and production share it. Returns the keys
     * deleted. If the store fails, the rows come back and the next sweep tries again.
     */
    async sweep(db: SQL, storage: Storage, now = Date.now()): Promise<string[]> {
        // Ids sort by creation, so every id made before the cutoff sorts below its time part.
        const before = ulid(now - UNUSED_FOR_MS).slice(0, 10);
        return db.begin(async (tx) => {
            const removed = await tx<{ key: string }[]>`
                delete from files f
                where f.id < ${before}
                    and not exists (
                        select 1 from notes n
                        where n.portrait_id = f.id
                            or strpos(n.body, f.id) > 0
                            or strpos(n.properties::text, f.id) > 0
                    )
                    and not exists (select 1 from spaces s where strpos(s.description, f.id) > 0)
                    -- Old versions and trashed notes too: restoring one must not bring back a broken image.
                    and not exists (
                        select 1 from note_versions v
                        where v.portrait_id = f.id
                            or strpos(v.body, f.id) > 0
                            or strpos(v.properties::text, f.id) > 0
                    )
                returning f.key`;
            for (const { key } of removed) {
                await storage.remove(key);
            }
            return removed.map((row) => row.key);
        });
    },
};

/** How long an upload may go unused before the sweep deletes it. */
export const UNUSED_FOR_MS = 24 * 60 * 60 * 1000;

/** Reads a POST /uploads/<space id> request into `files.upload`'s arguments. */
export async function readUpload(
    request: Request,
): Promise<{ spaceId: Ulid; bytes: Uint8Array; name: string | null; imagesOnly: boolean }> {
    const url = new URL(request.url);
    const spaceId = url.pathname.split("/")[2] ?? "";
    if (!v.is(ulidSchema, spaceId)) {
        throw new RpcError("INVALID_INPUT", "Not a space id");
    }
    const imagesOnly = url.searchParams.has("images");
    const limit = imagesOnly ? MAX_IMAGE_BYTES : MAX_ATTACHMENT_BYTES;
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > limit) {
        throw new RpcError("INVALID_INPUT", `${imagesOnly ? "Images" : "Files"} can be at most ${megabytes(limit)}`);
    }
    const header = request.headers.get("x-file-name");
    let name: string | null = null;
    try {
        name = header === null ? null : decodeURIComponent(header);
    } catch {
        name = header;
    }
    return { spaceId, bytes: new Uint8Array(await request.arrayBuffer()), name, imagesOnly };
}
