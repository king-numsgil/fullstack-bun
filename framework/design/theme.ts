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

/** Puts the remembered choice back on `<html>`. A no-op when there is none. */
export function applyStoredTheme(): void {
    const theme = storedTheme();
    if (theme) {
        document.documentElement.dataset.theme = theme;
    }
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
    try {
        localStorage.setItem(storageKey, theme);
    } catch {
        // Not remembered, but still applied for this page.
    }
}
