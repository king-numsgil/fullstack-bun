// What a render becomes, through Bun.Image: the PNG kept on the bucket, the Gallery's
// thumbnail, and the preview the model sees.

/** The Gallery's thumbnails: WebP, at most this many pixels on a side. */
const THUMB_SIDE = 512;
/** What the model sees: a JPEG at most this many pixels on a side (as the old server sent). */
const PREVIEW_SIDE = 1024;
/** TAMS's upscale stage gives at most 8.3 MP; anything far past it is not a render. */
const MAX_PIXELS = 4096 * 4096;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The render as a PNG: as TAMS served it when it is one, converted otherwise. */
export async function asPng(bytes: Uint8Array): Promise<Uint8Array> {
    if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return bytes;
    return new Bun.Image(bytes, { maxPixels: MAX_PIXELS }).png().bytes();
}

/** A PNG's size, from its header. */
export async function sizeOf(png: Uint8Array): Promise<{ width: number; height: number }> {
    const { width, height } = await new Bun.Image(png, { maxPixels: MAX_PIXELS }).metadata();
    return { width, height };
}

/** The Gallery's thumbnail of a render. */
export function thumbnail(png: Uint8Array): Promise<Uint8Array> {
    return new Bun.Image(png, { maxPixels: MAX_PIXELS })
        .resize(THUMB_SIDE, THUMB_SIDE, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .bytes();
}

/** The model's view of a render: a JPEG, as base64. */
export function preview(png: Uint8Array): Promise<string> {
    return new Bun.Image(png, { maxPixels: MAX_PIXELS })
        .resize(PREVIEW_SIDE, PREVIEW_SIDE, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBase64();
}
