// Where stored files go: an S3 bucket (dev and production; Cloudflare R2, public at
// cdn.numsgil.co), through Bun's S3 client, or a folder (tests, under .data/). Both behave the same, which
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
     * Anyone with its URL can open it (`publicUrl`): files uploaded into notes. Default:
     * private. R2 ignores this: a bucket is public or not as a whole (its public domain),
     * so private files need a bucket of their own.
     */
    public?: boolean;
    /**
     * Opened, it downloads under this name instead of showing in the browser
     * (Content-Disposition: attachment). For attachments: their address is on another site
     * than the app's pages, where a link's `download` attribute does nothing.
     */
    download?: string | undefined;
}

/** A Content-Disposition that downloads as `name`: plain ASCII for old clients, UTF-8 for the rest. */
export function attachmentDisposition(name: string): string {
    const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export interface Storage {
    put(key: string, data: string | Uint8Array | Blob, options?: PutOptions): Promise<void>;
    /** The file's bytes, or null when there is none. */
    get(key: string): Promise<Uint8Array | null>;
    stat(key: string): Promise<StoredFile | null>;
    /** Deleting a missing file is not an error. */
    remove(key: string): Promise<void>;
    /** Where a public file opens. Throws when the store has no public address. */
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
 * An S3 bucket. With no client, `Bun.s3`, which reads S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
 * S3_ENDPOINT, S3_REGION and S3_BUCKET from the environment. Public files open under
 * `publicBase`, by default S3_PUBLIC_URL (the bucket's public domain, https://cdn.numsgil.co).
 */
export function s3Storage(client: Bun.S3Client = Bun.s3, publicBase = process.env.S3_PUBLIC_URL): Storage {
    return {
        async put(key, data, options) {
            await client.write(checkKey(key), data, {
                type: typeOf(key),
                acl: options?.public ? "public-read" : "private",
                contentDisposition:
                    options?.download === undefined ? undefined : attachmentDisposition(options.download),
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
            if (!publicBase) {
                throw new Error("S3_PUBLIC_URL is not set: the bucket's public address (see the app's .env)");
            }
            return `${publicBase.replace(/\/$/, "")}/${checkKey(key)}`;
        },
    };
}

/**
 * A folder on disk (tests): each key is a file under `root`. Its files open at
 * `/files/<key>`, served by `route`, public or not: tests only.
 */
export function folderStorage(root: string): Storage {
    const path = (key: string) => join(root, checkKey(key));
    // Download names, in memory: a folder is for tests, which serve what they stored.
    const downloads = new Map<string, string>();
    return {
        async put(key, data, options) {
            await mkdir(dirname(path(key)), { recursive: true });
            await Bun.write(path(key), data);
            if (options?.download === undefined) downloads.delete(key);
            else downloads.set(key, options.download);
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
                if (!(await file.exists())) return new Response("Not found", { status: 404 });
                const download = downloads.get(key);
                return new Response(file, {
                    headers: download === undefined ? {} : { "Content-Disposition": attachmentDisposition(download) },
                });
            } catch {
                return new Response("Not found", { status: 404 });
            }
        },
    };
}

/**
 * The server's storage: the bucket when S3_BUCKET is set (dev and production, from `.env`);
 * in tests (NODE_ENV "test"), always a fresh folder under .data/test-files/, so no test
 * reaches the bucket unless it asks for it. Null without either: uploads are refused.
 */
export function storageFromEnv(): Storage | null {
    if (process.env.NODE_ENV === "test") {
        return folderStorage(join(import.meta.dir, "..", ".data", "test-files", `server-${crypto.randomUUID()}`));
    }
    return process.env.S3_BUCKET ? s3Storage() : null;
}
