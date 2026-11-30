/**
 * Light and dark, for Panda's `_light` / `_dark`.
 *
 * Dark is the default. The page follows the OS (`prefers-color-scheme`) until someone
 * picks a theme, which puts `data-theme="dark"` or `"light"` on `<html>` (see `theme.ts`);
 * the attribute then wins over the OS either way. Each condition lists its two outputs as
 * sibling keys: the explicit attribute, or the OS setting when no attribute contradicts it.
 */
export const conditions = {
    light: {
        "&:where([data-theme=light], [data-theme=light] *)": "@slot",
        "@media (prefers-color-scheme: light)": {
            "&:where(:root:not([data-theme=dark]), :root:not([data-theme=dark]) *)": "@slot",
        },
    },
    dark: {
        "&:where([data-theme=dark], [data-theme=dark] *)": "@slot",
        "@media (prefers-color-scheme: dark)": {
            "&:where(:root:not([data-theme=light]), :root:not([data-theme=light]) *)": "@slot",
        },
    },
} as const;
