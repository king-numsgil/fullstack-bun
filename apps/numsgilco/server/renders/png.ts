// PNGs by hand, for what Bun.Image cannot do (Bun 1.4.5 has no crop): read a PNG's pixels,
// cut a rectangle, write it back. Only 8-bit, non-interlaced grayscale or truecolor, with or
// without alpha; `readPng` refuses the rest, and `cropPng` has Bun.Image rewrite those first.
// zlib streams through Bun.inflateSync / deflateSync, which default to raw deflate:
// `windowBits: 15` makes inflateSync read the zlib framing PNG uses, but deflateSync ignores
// it (Bun 1.4.5, measured 2026-12-10: raw deflate whatever windowBits says), so `zlibStream`
// frames its output by hand.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ZLIB = { windowBits: 15 } as const;

/** `raw` as a zlib stream: a header (deflate, 32 KB window, no dictionary), raw deflate, its Adler-32. */
function zlibStream(raw: Uint8Array<ArrayBuffer>): Uint8Array {
    const body = Bun.deflateSync(raw, { level: 1 });
    const out = new Uint8Array(2 + body.length + 4);
    // 0x78 0x01: CMF and FLG, a multiple of 31 as zlib requires.
    out.set([0x78, 0x01], 0);
    out.set(body, 2);
    new DataView(out.buffer).setUint32(2 + body.length, Bun.hash.adler32(raw));
    return out;
}

/** Bytes per pixel, by PNG color type (8 bits per channel). */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

/** A PNG's pixels, unfiltered: `height` rows of `width * channels` bytes. */
export interface Pixels {
    width: number;
    height: number;
    colorType: number;
    channels: number;
    data: Uint8Array;
}

/** The pixels of a PNG this module reads; null for one it does not (palette, 16-bit, interlaced). */
export function readPng(png: Uint8Array): Pixels | null {
    if (!SIGNATURE.every((byte, i) => png[i] === byte)) return null;
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    let width = 0;
    let height = 0;
    let colorType = -1;
    const idat: Uint8Array[] = [];
    for (let at = 8; at + 8 <= png.length;) {
        const length = view.getUint32(at);
        const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
        const data = png.subarray(at + 8, at + 8 + length);
        if (type === "IHDR") {
            width = view.getUint32(at + 8);
            height = view.getUint32(at + 12);
            const bitDepth = data[8];
            colorType = data[9] ?? -1;
            const interlace = data[12];
            if (bitDepth !== 8 || interlace !== 0 || CHANNELS[colorType] === undefined) return null;
        } else if (type === "IDAT") {
            idat.push(data);
        } else if (type === "IEND") {
            break;
        }
        at += 12 + length;
    }
    const channels = CHANNELS[colorType];
    if (!channels || width === 0 || height === 0) return null;

    const joined = new Uint8Array(idat.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of idat) {
        joined.set(part, offset);
        offset += part.length;
    }
    const raw = Bun.inflateSync(joined, ZLIB);
    const stride = width * channels;
    if (raw.length < height * (stride + 1)) return null;
    const data = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        unfilter(
            raw[y * (stride + 1)] ?? 0,
            raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)),
            data,
            y,
            stride,
            channels,
        );
    }
    return { width, height, colorType, channels, data };
}

/** Undoes row `y`'s filter into `out` (PNG spec, section 9), from the row above already there. */
function unfilter(filter: number, row: Uint8Array, out: Uint8Array, y: number, stride: number, bpp: number): void {
    const at = y * stride;
    const up = (x: number) => (y === 0 ? 0 : (out[at - stride + x] ?? 0));
    const left = (x: number) => (x < bpp ? 0 : (out[at + x - bpp] ?? 0));
    const upLeft = (x: number) => (x < bpp || y === 0 ? 0 : (out[at - stride + x - bpp] ?? 0));
    for (let x = 0; x < stride; x++) {
        const value = row[x] ?? 0;
        let predicted = 0;
        if (filter === 1) predicted = left(x);
        else if (filter === 2) predicted = up(x);
        else if (filter === 3) predicted = (left(x) + up(x)) >> 1;
        else if (filter === 4) {
            const a = left(x);
            const b = up(x);
            const c = upLeft(x);
            const p = a + b - c;
            const pa = Math.abs(p - a);
            const pb = Math.abs(p - b);
            const pc = Math.abs(p - c);
            predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        out[at + x] = (value + predicted) & 0xff;
    }
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, Bun.hash.crc32(out.subarray(4, 8 + data.length)));
    return out;
}

/** Pixels as a PNG (every row unfiltered: these are short-lived, for Bun.Image to read). */
export function writePng(pixels: Pixels): Uint8Array<ArrayBuffer> {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, pixels.width);
    view.setUint32(4, pixels.height);
    header.set([8, pixels.colorType, 0, 0, 0], 8);
    const stride = pixels.width * pixels.channels;
    const raw = new Uint8Array(pixels.height * (stride + 1));
    for (let y = 0; y < pixels.height; y++) {
        raw.set(pixels.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const parts = [
        new Uint8Array(SIGNATURE),
        chunk("IHDR", header),
        chunk("IDAT", zlibStream(raw)),
        chunk("IEND", new Uint8Array()),
    ];
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

/** The rectangle of `pixels` at (x, y), `width` by `height` (inside the picture). */
export function crop(pixels: Pixels, x: number, y: number, width: number, height: number): Pixels {
    const stride = pixels.width * pixels.channels;
    const rowBytes = width * pixels.channels;
    const data = new Uint8Array(height * rowBytes);
    for (let row = 0; row < height; row++) {
        const from = (y + row) * stride + x * pixels.channels;
        data.set(pixels.data.subarray(from, from + rowBytes), row * rowBytes);
    }
    return { ...pixels, width, height, data };
}

/** A PNG's pixels, through Bun.Image first when this module cannot read it as it is. */
export async function pixelsOf(png: Uint8Array): Promise<Pixels> {
    const direct = readPng(png);
    if (direct) return direct;
    const plain = readPng(await new Bun.Image(png, { maxPixels: 4096 * 4096 }).png().bytes());
    if (!plain) throw new Error("This PNG cannot be read for tiles");
    return plain;
}
