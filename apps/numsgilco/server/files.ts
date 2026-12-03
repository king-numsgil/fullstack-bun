// Images uploaded into a space's notes. They go up through the app (POST /uploads/<space>,
// the raw bytes as the body), which checks who is asking and what the bytes are, then
// stores them public: pages link to their public address (cdn.numsgil.co) and the app
// never serves them.
import type { SQL } from "bun";
import * as v from "valibot";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { requireRole } from "./policies.ts";
import type { Storage } from "./storage.ts";
import { ulid, ulidSchema, type Ulid } from "./ulid.ts";

export const fileId = ulidSchema;

/** An uploaded file, as the editor gets it back. */
export interface UploadedFile {
    id: Ulid;
    url: string;
    name: string;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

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

/** A name to keep: the file's name without its folder, trimmed, at most 200 characters. */
function cleanName(raw: string | null): string {
    const name = (raw ?? "").split(/[\\/]/).pop()?.trim() ?? "";
    return name === "" ? "image" : name.slice(0, 200);
}

export const files = {
    /** Stores an image in a space (owner and editors) and records it. */
    async upload(
        db: SQL,
        storage: Storage,
        viewer: SessionUser,
        spaceId: Ulid,
        bytes: Uint8Array,
        rawName: string | null,
    ): Promise<UploadedFile> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        if (bytes.length === 0) {
            throw new RpcError("INVALID_INPUT", "The file is empty");
        }
        if (bytes.length > MAX_UPLOAD_BYTES) {
            throw new RpcError("INVALID_INPUT", `Images can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`);
        }
        const ext = imageExtension(bytes);
        if (!ext) {
            throw new RpcError("INVALID_INPUT", "Only PNG, JPEG, GIF, WebP and AVIF images can be uploaded");
        }
        const id = ulid();
        const key = `spaces/${spaceId}/${id}.${ext}`;
        const name = cleanName(rawName);
        // First: without a public address, nothing is stored.
        const url = storage.publicUrl(key);
        await storage.put(key, bytes, { public: true });
        await db`
            insert into files (id, space_id, key, url, name, type, size, uploaded_by)
            values (${id}, ${spaceId}, ${key}, ${url}, ${name}, ${Bun.file(key).type}, ${bytes.length}, ${viewer.id})`;
        return { id, url, name };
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
export async function readUpload(request: Request): Promise<{ spaceId: Ulid; bytes: Uint8Array; name: string | null }> {
    const spaceId = new URL(request.url).pathname.split("/")[2] ?? "";
    if (!v.is(ulidSchema, spaceId)) {
        throw new RpcError("INVALID_INPUT", "Not a space id");
    }
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_UPLOAD_BYTES) {
        throw new RpcError("INVALID_INPUT", `Images can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`);
    }
    const header = request.headers.get("x-file-name");
    let name: string | null = null;
    try {
        name = header === null ? null : decodeURIComponent(header);
    } catch {
        name = header;
    }
    return { spaceId, bytes: new Uint8Array(await request.arrayBuffer()), name };
}
