import { RpcError, type RpcErrorPayload } from "@numsgil/framework/errors";

/** An image as the server stored it: `url` is where pages show it. */
export interface Uploaded {
    id: string;
    url: string;
    name: string;
}

/**
 * Uploads an image into a space (owner and editors): POST /uploads/<space id>, the file
 * as the body. Fails with an RpcError, like a procedure, so `messageFor` explains it.
 */
export async function uploadImage(spaceId: string, file: File): Promise<Uploaded> {
    const response = await fetch(`/uploads/${spaceId}`, {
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

/** Markdown for an image: its name as the alt text, without what would break the syntax. */
export function imageMarkdown(image: Uploaded): string {
    const alt = image.name.replace(/\.[a-z0-9]+$/i, "").replace(/[[\]\\]/g, "");
    return `![${alt}](${image.url})`;
}
