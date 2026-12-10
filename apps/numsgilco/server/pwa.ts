// What makes numsgil.co installable: its web app manifest and the icons it names. No offline
// use (TODO.md, "numsgil.co as a PWA").
import icon192 from "@numsgil/design/assets/goblin-192.png";
import icon512 from "@numsgil/design/assets/goblin-512.png";
import maskable512 from "@numsgil/design/assets/goblin-maskable-512.png";
import { importedFile } from "@numsgil/framework/server";

const icons = [
    { file: importedFile(icon192), sizes: "192x192", purpose: "any" },
    { file: importedFile(icon512), sizes: "512x512", purpose: "any" },
    // On the dark background, the goblin inside the safe circle: the platform crops it.
    { file: importedFile(maskable512), sizes: "512x512", purpose: "maskable" },
];

/** The design system's dark `bg`: the splash screen and the window before the page paints. */
const BACKGROUND = "#111813";

const manifest = {
    id: "/",
    name: "numsgil.co",
    short_name: "numsgil.co",
    description: "Notes in spaces, with links, math and sharing; Pathfinder's rules and spellbooks.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: BACKGROUND,
    theme_color: BACKGROUND,
    icons: icons.map((icon) => ({ src: icon.file.url, sizes: icon.sizes, type: "image/png", purpose: icon.purpose })),
};

/** `/manifest.webmanifest` (`app/index.html` links it) and its icons, for `Bun.serve`'s routes. */
export const pwaRoutes: Record<string, () => Response> = {
    "/manifest.webmanifest": () =>
        new Response(JSON.stringify(manifest), {
            headers: { "content-type": "application/manifest+json", "cache-control": "no-cache" },
        }),
    ...Object.fromEntries(icons.map((icon) => [icon.file.url, icon.file.route])),
};
