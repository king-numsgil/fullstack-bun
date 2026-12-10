// What a render becomes, through Bun.Image: the PNG kept on the bucket, the Gallery's
// thumbnail, and what the model sees (a preview, a larger view, tiles).
import { crop, pixelsOf, writePng } from "./png.ts";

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
export function preview(png: Uint8Array, side = PREVIEW_SIDE): Promise<string> {
    return new Bun.Image(png, { maxPixels: MAX_PIXELS })
        .resize(side, side, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBase64();
}

/** About as much as the model sees of one image: larger is scaled down before it looks. */
export const DETAIL_SIDE = 1568;

/** One piece of a render cut into a grid, as the model sees it. */
export interface Tile {
    row: number;
    column: number;
    /** A JPEG at most DETAIL_SIDE on a side, as base64. */
    data: string;
}

/**
 * A render cut into `columns` by `rows` tiles, left to right then top to bottom; the last
 * column and row take what division leaves. Bun.Image has no crop: png.ts cuts the pixels.
 */
export async function tiles(png: Uint8Array, columns: number, rows: number): Promise<Tile[]> {
    const pixels = await pixelsOf(png);
    const width = Math.floor(pixels.width / columns);
    const height = Math.floor(pixels.height / rows);
    const out: Tile[] = [];
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const w = column === columns - 1 ? pixels.width - width * column : width;
            const h = row === rows - 1 ? pixels.height - height * row : height;
            const piece = writePng(crop(pixels, column * width, row * height, w, h));
            out.push({ row, column, data: await preview(piece, DETAIL_SIDE) });
        }
    }
    return out;
}
