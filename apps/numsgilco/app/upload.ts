import { RpcError, type RpcErrorPayload } from "@numsgil/framework/errors";

/** A file as the server stored it: `url` is where pages show or download it. */
export interface Uploaded {
    id: string;
    url: string;
    name: string;
    /** What the server found the bytes to be (server/files.ts). */
    kind: "image" | "text" | "zip" | "file";
    size: number;
}

/** A note's portrait: an uploaded image, as the note gives it back. */
export type Portrait = Pick<Uploaded, "id" | "url" | "name">;

/**
 * Uploads a file into a space (owner and editors): POST /uploads/<space id>, the file as
 * the body. `imagesOnly` refuses anything else (a portrait). Fails with an RpcError, like
 * a procedure, so `messageFor` explains it.
 */
export async function uploadFile(spaceId: string, file: File, { imagesOnly = false } = {}): Promise<Uploaded> {
    // The server's limits (server/files.ts), checked first: over them, it answers before
    // the file is sent and the browser sees the connection drop instead of the message.
    const limit = imagesOnly || file.type.startsWith("image/") ? 10 : 50;
    if (file.size > limit * 1024 * 1024) {
        throw new RpcError("INVALID_INPUT", `${file.name} is too big: at most ${limit} MB`);
    }
    const response = await fetch(`/uploads/${spaceId}${imagesOnly ? "?images" : ""}`, {
        method: "POST",
        body: file,
        headers: {
            "Content-Type": file.type || "application/octet-stream",
            "X-File-Name": encodeURIComponent(file.name),
        },
    });
    const body = (await response.json().catch(() => null)) as Uploaded | { error: RpcErrorPayload } | null;
    if (!response.ok || body === null || "error" in body) {
        throw body !== null && "error" in body
            ? RpcError.fromPayload(body.error)
            : new RpcError("INTERNAL", `Upload failed (${response.status})`);
    }
    return body;
}

/**
 * Markdown for an uploaded file, on a line of its own: an image shows, a text file shows
 * as code (`![name](address)`: the renderer knows it is an attachment), anything else is
 * a download link. The name loses what would break the syntax; an image's, its extension.
 */
export function fileMarkdown(file: Uploaded): string {
    const name = file.name.replace(/[[\]\\]/g, "");
    if (file.kind === "image") return `![${name.replace(/\.[a-z0-9]+$/i, "")}](${file.url})`;
    return file.kind === "text" ? `![${name}](${file.url})` : `[${name}](${file.url})`;
}
