/**
 * Light or dark, in the browser.
 *
 * With no choice made, the page follows the OS (the CSS does that on its own). Choosing a
 * theme puts `data-theme` on `<html>`, which wins over the OS, and remembers it in
 * `localStorage`. Call `applyStoredTheme()` once at startup, before rendering.
 */
export type ThemeName = "dark" | "light";

const storageKey = "theme";

function isTheme(value: unknown): value is ThemeName {
    return value === "dark" || value === "light";
}

/** The theme picked earlier on this browser, or null to follow the OS. */
export function storedTheme(): ThemeName | null {
    try {
        const value = localStorage.getItem(storageKey);
        return isTheme(value) ? value : null;
    } catch {
        // Storage can be blocked (private windows, sandboxed frames): follow the OS.
        return null;
    }
}

/**
 * Points `<meta name="theme-color">` (an installed app's title bar, a phone's status bar) at
 * the app bar's color, `surface`, as the theme on screen has it. Read from the CSS variable,
 * so it follows the toggle and the OS alike. A no-op on a page without the meta tag.
 */
function syncThemeColor(): void {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const color = getComputedStyle(document.documentElement).getPropertyValue("--colors-surface").trim();
    if (meta && color) {
        meta.content = color;
    }
}

/**
 * Puts the remembered choice back on `<html>` (a no-op when there is none), and keeps the
 * page's `theme-color` in step with the theme from then on.
 */
export function applyStoredTheme(): void {
    const theme = storedTheme();
    if (theme) {
        document.documentElement.dataset.theme = theme;
    }
    syncThemeColor();
    // Following the OS: its switch changes the colors without a call here.
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", syncThemeColor);
}

/** The theme on screen: the explicit choice if there is one, otherwise the OS's. */
export function currentTheme(): ThemeName {
    const explicit = document.documentElement.dataset.theme;
    if (isTheme(explicit)) {
        return explicit;
    }
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

/** Switches to `theme` and remembers it. */
export function setTheme(theme: ThemeName): void {
    document.documentElement.dataset.theme = theme;
    syncThemeColor();
    try {
        localStorage.setItem(storageKey, theme);
    } catch {
        // Not remembered, but still applied for this page.
    }
}
