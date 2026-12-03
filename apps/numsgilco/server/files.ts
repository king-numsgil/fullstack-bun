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
};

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
