// Files a server module imports (`import icon from "./icon.png"`), served by the server.
import { basename, dirname, join } from "node:path";

/** What the build makes of an imported file: the URL of its hashed copy ("/icon-a1b2c3.png"). */
const BUILT = /^\/[^/\\]+$/;

/**
 * Serves a file that server code imported, for what no HTML references: a web app
 * manifest's icons, say. Returns the URL to give out and the route that answers it:
 *
 * ```ts
 * import icon from "@numsgil/design/assets/goblin-512.png";
 * const served = importedFile(icon);
 * Bun.serve({ routes: { [served.url]: served.route } });
 * ```
 *
 * Bun gives such an import a different value in each mode, which this hides. In dev it is
 * the source file's path, served here at `/_assets/<name>` and revalidated on every visit.
 * In the production build it is the URL of a hashed copy beside `server.js` (`publicPath`),
 * which nothing else serves: served at that URL, cached for good.
 */
export function importedFile(imported: string): { url: string; route: () => Response } {
    const built = BUILT.test(imported);
    const path = built ? join(dirname(Bun.main), imported.slice(1)) : imported;
    const url = built ? imported : `/_assets/${basename(imported)}`;
    const cacheControl = built ? "public, max-age=31536000, immutable" : "no-cache";
    return {
        url,
        route: () => new Response(Bun.file(path), { headers: { "cache-control": cacheControl } }),
    };
}
