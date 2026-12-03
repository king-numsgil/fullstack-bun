// Stored files: the folder tests use, and the real bucket (Cloudflare R2, from .env; skipped
// when it is not configured). Both must behave the same.
import { afterAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { checkKey, folderStorage, s3Storage, type Storage } from "../server/storage.ts";

const run = crypto.randomUUID();
const folder = join(import.meta.dir, "..", ".data", "test-files", run);

afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
});

/** What every backend must do. `prefix` keeps a run's files apart in a shared bucket. */
function behavesLikeStorage(storage: () => Storage, prefix: string) {
    const key = `${prefix}/hello.txt`;
    const text = `Hello from numsgil.co, ${new Date().toISOString()}`;

    test("writes a file, reads it back, knows its size and type", async () => {
        await storage().put(key, text);
        expect(new TextDecoder().decode((await storage().get(key)) ?? new Uint8Array())).toBe(text);
        expect(await storage().stat(key)).toEqual({ size: Buffer.byteLength(text), type: "text/plain;charset=utf-8" });
    });

    test("deletes it; a missing file is null, and deleting it again is fine", async () => {
        await storage().remove(key);
        expect(await storage().get(key)).toBeNull();
        expect(await storage().stat(key)).toBeNull();
        await storage().remove(key);
    });

    test("bytes go through untouched", async () => {
        const bytes = new Uint8Array(256).map((_, i) => i);
        await storage().put(`${prefix}/deep/er/bytes.bin`, bytes);
        expect(await storage().get(`${prefix}/deep/er/bytes.bin`)).toEqual(bytes);
        await storage().remove(`${prefix}/deep/er/bytes.bin`);
    });
}

test("keys stay inside the store", () => {
    for (const bad of ["../x", "a/../../x", "/etc/passwd", "a\\b", "", "a//b", "./a", "a/"]) {
        expect(() => checkKey(bad)).toThrow("Not a storage key");
    }
    expect(checkKey("notes/01ARZ3NDEKTSV4RRFFQ69G5FAV/portrait.png")).toBe(
        "notes/01ARZ3NDEKTSV4RRFFQ69G5FAV/portrait.png",
    );
});

describe("a folder under .data/", () => {
    behavesLikeStorage(() => folderStorage(folder), "check");
});

const configured = ["S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_ENDPOINT", "S3_BUCKET"].every(
    (name) => !!process.env[name],
);

describe.skipIf(!configured)("the bucket (from .env)", () => {
    const prefix = `_test/${run}`;
    behavesLikeStorage(() => s3Storage(), prefix);

    test("is private: a signed link opens a file, the bare address does not", async () => {
        const key = `${prefix}/private.txt`;
        await s3Storage().put(key, "secret");
        try {
            const signed = Bun.s3.presign(key, { expiresIn: 60 });
            const response = await fetch(signed);
            expect(response.status).toBe(200);
            expect(await response.text()).toBe("secret");
            const bare = new URL(signed);
            bare.search = "";
            // Refused either way: 403 on DigitalOcean, 400 on R2.
            expect([400, 403]).toContain((await fetch(bare)).status);
        } finally {
            await s3Storage().remove(key);
        }
    });

    test.skipIf(!process.env.S3_PUBLIC_URL)("a public file opens at the public address, unsigned", async () => {
        const key = `${prefix}/public.txt`;
        await s3Storage().put(key, "public", { public: true });
        try {
            const url = s3Storage().publicUrl(key);
            expect(url).toStartWith(`${process.env.S3_PUBLIC_URL?.replace(/\/$/, "")}/`);
            const response = await fetch(url);
            expect(response.status).toBe(200);
            expect(await response.text()).toBe("public");
        } finally {
            await s3Storage().remove(key);
        }
    });

    test.skipIf(!process.env.S3_PUBLIC_URL)("an attachment downloads under its own name", async () => {
        const key = `${prefix}/attachment.txt`;
        await s3Storage().put(key, "const g = 9.81;", { public: true, download: "orbit sim é.ts" });
        try {
            const response = await fetch(s3Storage().publicUrl(key));
            expect(response.headers.get("content-type")).toStartWith("text/plain");
            expect(response.headers.get("content-disposition")).toBe(
                `attachment; filename="orbit sim _.ts"; filename*=UTF-8''orbit%20sim%20%C3%A9.ts`,
            );
        } finally {
            await s3Storage().remove(key);
        }
    });
});
