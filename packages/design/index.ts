// `@numsgil/design`: the design system's components and theme switching, for the browser.
// Fonts are a separate side-effect import (`@numsgil/design/fonts`); styles come from the
// app's Panda config (`designSystem: "@numsgil/design"`).
export { AppShell, SidebarSection } from "./components/app-shell.tsx";
export { ChevronIcon, MenuIcon, PencilIcon } from "./components/icons.tsx";
export { Logo } from "./components/logo.tsx";
export { ThemeToggle } from "./components/theme-toggle.tsx";
export { applyStoredTheme, currentTheme, setTheme, storedTheme, type ThemeName } from "./theme.ts";
