import { Moon, Sun } from "@lucide/solid";
import { createSignal } from "solid-js";
import { button } from "@numsgil/design/recipes";
import { currentTheme, setTheme } from "../theme.ts";

/** Switches between dark and light: a sun in the dark (to light), a moon in the light. */
export function ThemeToggle() {
    const [theme, setThemeSignal] = createSignal(currentTheme());
    const label = () => (theme() === "dark" ? "Switch to the light theme" : "Switch to the dark theme");

    function toggle() {
        const next = theme() === "dark" ? "light" : "dark";
        setTheme(next);
        setThemeSignal(next);
    }

    return (
        <button
            id="theme-toggle"
            type="button"
            class={button({ tone: "ghost", size: "icon" })}
            aria-label={label()}
            title={label()}
            onClick={toggle}
        >
            {theme() === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
    );
}
