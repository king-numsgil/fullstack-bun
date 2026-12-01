// Cache headers for the assets of an ahead-of-time built HTML route.
// Runtime-bundled routes (development: false, no build step) already get these from
// Bun; prebuilt ones only carry an ETag, so browsers revalidate every hashed chunk.

/** Chunks are content-hashed, so a URL never changes meaning: cache it forever. */
const IMMUTABLE = "public, max-age=31536000, immutable";
/** The HTML is served at every SPA path and names the current chunks: always revalidate (ETag). */
const REVALIDATE = "no-cache";

/**
 * Adds browser caching rules to an HTML route before you hand it to `Bun.serve`.
 *
 * Built JS and CSS files have a content hash in their name, so they are cached for
 * a year and never re-checked. The HTML page itself is re-checked on every visit
 * (it is cheap: an unchanged page answers "304 Not Modified"), so users pick up a
 * new deploy right away. Only affects the output of `bun run build`.
 *
 * @example
 * Bun.serve({ routes: { "/*": withCacheHeaders(index) } });
 */
export function withCacheHeaders(bundle: Bun.HTMLBundle): Bun.HTMLBundle {
    // `files` only exists on prebuilt bundles; in dev and runtime bundling this is a no-op.
    for (const file of bundle.files ?? []) {
        file.headers["cache-control"] = file.loader === "html" ? REVALIDATE : IMMUTABLE;
    }
    return bundle;
}
