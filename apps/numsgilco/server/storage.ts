// Where stored files go (uploads, later): a DigitalOcean Space in production, through
// Bun's S3 client, or a folder (tests, under .data/). Both behave the same, which
// tests/storage.test.ts checks. Keys look like paths ("notes/<id>/<name>.png"); the
// content type comes from the key's extension.
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface StoredFile {
    size: number;
    /** From the key's extension, e.g. "image/png", "text/plain;charset=utf-8". */
    type: string;
}

export interface Storage {
    put(key: string, data: string | Uint8Array | Blob): Promise<void>;
    /** The file's bytes, or null when there is none. */
    get(key: string): Promise<Uint8Array | null>;
    stat(key: string): Promise<StoredFile | null>;
    /** Deleting a missing file is not an error. */
    remove(key: string): Promise<void>;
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
 * S3_SECRET_ACCESS_KEY, S3_ENDPOINT, S3_REGION and S3_BUCKET from the environment.
 */
export function s3Storage(client: Bun.S3Client = Bun.s3): Storage {
    return {
        async put(key, data) {
            await client.write(checkKey(key), data, { type: typeOf(key) });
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
    };
}

/** A folder on disk (tests): each key is a file under `root`. */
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
    };
}
