// Where stored files go: the DigitalOcean Space (dev and production), through Bun's S3
// client, or a folder (tests, under .data/). Both behave the same, which
// tests/storage.test.ts checks. Keys look like paths ("spaces/<id>/<file>.png"); the
// content type comes from the key's extension.
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface StoredFile {
    size: number;
    /** From the key's extension, e.g. "image/png", "text/plain;charset=utf-8". */
    type: string;
}

export interface PutOptions {
    /**
     * Anyone with its URL can open it (`publicUrl`): files uploaded into notes, served by
     * the Space's CDN. Default: private, reached through the app only.
     */
    public?: boolean;
}

export interface Storage {
    put(key: string, data: string | Uint8Array | Blob, options?: PutOptions): Promise<void>;
    /** The file's bytes, or null when there is none. */
    get(key: string): Promise<Uint8Array | null>;
    stat(key: string): Promise<StoredFile | null>;
    /** Deleting a missing file is not an error. */
    remove(key: string): Promise<void>;
    /** Where a public file opens. */
    publicUrl(key: string): string;
    /** For a folder: the route serving its public files (`GET /files/*`), which the server mounts. */
    route?: (request: Request) => Promise<Response>;
}

/** Path-like and relative: no "..", no leading slash, no backslash. */
const KEY = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

export function checkKey(key: string): string {
    if (!KEY.test(key) || key.split("/").some((part) => part === "." || part === "..")) {
        throw new Error(`Not a storage key: ${JSON.stringify(key)}`);
    }
    return key;
}

/** The type Bun gives a file with this name. */
const typeOf = (key: string): string => Bun.file(key).type;

/**
 * An S3 bucket: the DigitalOcean Space. With no client, `Bun.s3`, which reads S3_ACCESS_KEY_ID,
 * S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION and S3_BUCKET from the environment. Public
 * files open at `publicBase` (the Space's CDN).
 */
export function s3Storage(client: Bun.S3Client = Bun.s3, publicBase = cdnBase()): Storage {
    return {
        async put(key, data, options) {
            await client.write(checkKey(key), data, {
                type: typeOf(key),
                acl: options?.public ? "public-read" : "private",
            });
        },
        async get(key) {
            const file = client.file(checkKey(key));
            return (await file.exists()) ? await file.bytes() : null;
        },
        async stat(key) {
            const file = client.file(checkKey(key));
            if (!(await file.exists())) {
                return null;
            }
            const stats = await file.stat();
            return { size: stats.size, type: stats.type };
        },
        async remove(key) {
            await client.delete(checkKey(key));
        },
        publicUrl(key) {
            return `${publicBase}/${checkKey(key)}`;
        },
    };
}

/**
 * The Space's CDN: S3_PUBLIC_URL, else DigitalOcean's address for the bucket and region
 * (https://<bucket>.<region>.cdn.digitaloceanspaces.com).
 */
function cdnBase(): string {
    const { S3_PUBLIC_URL, S3_BUCKET, S3_REGION } = process.env;
    return (S3_PUBLIC_URL ?? `https://${S3_BUCKET}.${S3_REGION}.cdn.digitaloceanspaces.com`).replace(/\/$/, "");
}

/**
 * A folder on disk (tests): each key is a file under `root`. Its files open at
 * `/files/<key>`, served by `route`, public or not: tests only.
 */
export function folderStorage(root: string): Storage {
    const path = (key: string) => join(root, checkKey(key));
    return {
        async put(key, data) {
            await mkdir(dirname(path(key)), { recursive: true });
            await Bun.write(path(key), data);
        },
        async get(key) {
            const file = Bun.file(path(key));
            return (await file.exists()) ? await file.bytes() : null;
        },
        async stat(key) {
            const file = Bun.file(path(key));
            return (await file.exists()) ? { size: file.size, type: typeOf(key) } : null;
        },
        async remove(key) {
            await rm(path(key), { force: true });
        },
        publicUrl(key) {
            return `/files/${checkKey(key)}`;
        },
        async route(request) {
            const key = decodeURIComponent(new URL(request.url).pathname.replace(/^\/files\//, ""));
            try {
                const file = Bun.file(path(key));
                return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
            } catch {
                return new Response("Not found", { status: 404 });
            }
        },
    };
}

/**
 * The server's storage: the Space when S3_BUCKET is set (dev and production, from `.env`);
 * in tests (NODE_ENV "test"), always a fresh folder under .data/test-files/, so no test
 * reaches the Space unless it asks for it. Null without either: uploads are refused.
 */
export function storageFromEnv(): Storage | null {
    if (process.env.NODE_ENV === "test") {
        return folderStorage(join(import.meta.dir, "..", ".data", "test-files", `server-${crypto.randomUUID()}`));
    }
    return process.env.S3_BUCKET ? s3Storage() : null;
}
