// The web app manifest's checks, shared by the dev server's test (pwa.test.ts) and the
// production build's (production.test.ts), whose icons are served from a different place.
import { expect } from "bun:test";

interface Manifest {
    start_url: string;
    display: string;
    icons: { src: string; sizes: string; type: string; purpose: string }[];
}

/** The manifest at `base` says what installing needs, and every icon it names is a PNG served there. */
export async function expectInstallable(base: string): Promise<void> {
    const response = await fetch(`${base}/manifest.webmanifest`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/manifest+json");
    const manifest = (await response.json()) as Manifest;
    expect([manifest.start_url, manifest.display]).toEqual(["/", "standalone"]);
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
        "192x192 any",
        "512x512 any",
        "512x512 maskable",
    ]);
    for (const icon of manifest.icons) {
        const image = await fetch(new URL(icon.src, base));
        expect({ src: icon.src, status: image.status, type: image.headers.get("content-type") }).toEqual({
            src: icon.src,
            status: 200,
            type: "image/png",
        });
        // A PNG's signature, then its width and height (IHDR) as the manifest says.
        const bytes = new DataView(await image.arrayBuffer());
        const size = icon.sizes.split("x").map(Number);
        expect([bytes.getUint32(0), bytes.getUint32(16), bytes.getUint32(20)]).toEqual([0x89504e47, ...size]);
    }
}
