import { createSignal } from "solid-js";
import { currentTheme, setTheme } from "@numsgil/framework/design/theme.ts";
import { button } from "@/styled-system/recipes";

/** Switches between dark and light; the label names the theme it switches to. */
export function ThemeToggle() {
    const [theme, setThemeSignal] = createSignal(currentTheme());

    function toggle() {
        const next = theme() === "dark" ? "light" : "dark";
        setTheme(next);
        setThemeSignal(next);
    }

    return (
        <button id="theme-toggle" type="button" class={button({ tone: "ghost", size: "sm" })} onClick={toggle}>
            {theme() === "dark" ? "Light" : "Dark"}
        </button>
    );
}
