# Working on @numsgil/design

The Numsgil design system and the components every app can share. How apps use it is in the root `CLAUDE.md`; why it
looks the way it does is in `docs/decisions.md` ("Design system: Numsgil"). `/styleguide` in the testbed renders
every piece: keep it in step, and check changes with `bun run typecheck` and `bun run test` from the root.

## How it is built

It is a Panda **design system** (Panda 2's `panda lib`), not a plain preset:

- `panda.config.ts` builds it: preset-base + `numsgil` (`preset.ts`), `strictTokens`, scanning `components/`.
- `bun run lib` = `panda codegen` (writes `styled-system/`, what components import as `@numsgil/design/css` and
  `/recipes`) + `panda lib` (writes `dist/panda/`: the bundled preset and the components' extracted styles). Both
  folders are generated and git-ignored. `bun run watch` (`watch.ts`, an app's `dev:design`) reruns `bun run lib` on
  every change to the sources. Not `codegen --watch` beside `lib --watch`: run separately, `lib` can publish a new
  recipe before `codegen` writes its file, and the app's import of it fails to resolve.
- An app writes `designSystem: "@numsgil/design"`; its Panda reads `dist/panda/`, so it gets every token and recipe
  and the components' CSS without scanning this package.
- `panda lib` rewrites this package.json's `exports` (2-space indent) when the generated entries change: run
  `bun fmt --no-script package.json` after it does. `.` (`index.ts`) and `./fonts` are ours and survive.

## Rules for this package

- **No app or framework code.** Components import Solid, this package's own `@numsgil/design/css` / `/recipes`, and
  each other.
- **Public surface**: `index.ts` (components, theme switching) and `fonts.ts`, browser code, and `palette.ts` (the
  colors' values, plain data, for a server too: numsgil.co puts them in its ` ```svg ` drawings).
- **A component** goes in `components/`, is exported from `index.ts`, and gets a section on `/styleguide`. Style it
  with the recipes and `css()`; a new look is a new recipe in `recipes/`, registered in `preset.ts`.
- **Peer dependencies**: `solid-js`, `@solidjs/web` (the app's copy). Panda is a dev dependency: apps bring their own.

## Layout

```
preset.ts            Assembles the preset: tokens, semantic colors, conditions, global styles, recipes
palette.ts           The colors' values, dark and light; colors.ts makes the semantic tokens of them
tokens.ts, colors.ts, type.ts, conditions.ts (light/dark), keyframes.ts, global.ts (plain elements)
recipes/             One recipe per file
components/          Logo (the goblin), ThemeToggle, AppShell + SidebarSection (an app's frame; revealSidebar()
                     opens the drawer on phones), Menu (a dropdown), Combobox (a searchable select: a
                     control like a `<select>`, a popover with a search field over `options(text)`,
                     asked with "" on opening), CommandPalette (Ctrl+K search; `suggest`
                     fills it before anything is typed), Toaster + toast() (short messages with an optional
                     button, `key` to replace one in place; module-wide like the drawer, so one Toaster per
                     page), Lightbox (pictures over the whole screen: arrows, keys, swipes, an
                     optional info panel; pinch zoom off while open), icons.tsx (three hand-drawn icons; new ones
                     come from @lucide/solid, a dependency of this package and of apps that use it)
assets/              goblin.svg (logo and favicon), goblin-32.png and goblin-180.png (favicon fallback and
                     Apple touch icon), goblin-192.png, goblin-512.png and goblin-maskable-512.png (an app
                     manifest's icons), goblin.png (the owner's original 500 × 500 avatar, unused)
theme.ts             Light/dark in the browser: applyStoredTheme, currentTheme, setTheme; both keep a page's
                     `<meta name="theme-color">` at the bar's color (`--colors-surface`)
autofill.ts          noAutofill: spread on every text field, select and textarea, so neither the browser nor a
                     password manager (each has its own attribute) fills it
fonts.ts             The two self-hosted typefaces (side-effect CSS import)
index.ts             The package's entry
```

## Internals

- `preset.ts` replaces `preset-panda` (only `preset-base` stays), so its tokens are the only ones.
- `_light` / `_dark` mean an explicit `data-theme` on `<html>`, or the OS when no attribute contradicts it.
- `globalCss` styles plain elements with the same style objects as the `button` recipe and inputs, so recipes only
  add variants.
- While a modal `<dialog>` is open (`html:has(dialog:modal)`), the page does not scroll, only the dialog does
  (`overscroll-behavior: contain`). The page's scrollbar is thin, in the theme's colors, with no reserved gutter
  (the owner's choice, 2026-12-05): opening a modal shifts the page by that thin width.

## Assets

- `goblin.svg` is the owner's avatar, exported from Affinity Designer, with its `viewBox` cropped to the goblin
  (`24 76 452 344`). About 50 KB, most of it four embedded raster textures.
- The PNGs are rendered from that SVG, not resized from `goblin.png` (whose 500 × 500 canvas has wide margins).
  Method, if the SVG changes: in a `Bun.WebView`, navigate to `about:blank`, set
  `Emulation.setDefaultBackgroundColorOverride` to transparent, load a page with the SVG as a data-URL `<img>` drawn
  512 px square with `object-fit: contain`, then `Page.captureScreenshot` with `clip: { x: 0, y: 0, width: 512,
height: 512, scale: size / 512 }`. A WebView ignores tiny window sizes and cannot load `file://` from a data page.
  The maskable icon is the goblin 320 px wide on `#111813` (dark `bg`): its box's diagonal then fits the safe zone,
  the centered circle of 80 % of the size, whatever shape the platform crops to.
- Apps reach them through the `./assets/*` export: `import url from "@numsgil/design/assets/goblin.svg"` in code
  (Bun copies the file and the import is its URL), or `href="@numsgil/design/assets/goblin.svg"` in `index.html`
  (Bun's HTML bundler resolves package specifiers in `<link href>`). Either way the build hashes the file.
- `bun-env.d.ts` declares `*.svg` / `*.png` imports; `components/logo.tsx` references it so apps' type checks see it.

## Gotchas

- Panda checks token names in `css()` calls but not inside the config (recipes, `globalCss`, text styles): a typo
  there is emitted as a raw CSS value. Grep an app's `styled-system/styles.css` after changing them.
- An app's Panda only writes the CSS of recipe variants it can read in the source: `sidebarLink({ active: isOpen() })`
  gets no CSS for `active`. Write the literal calls (`isOpen() ? sidebarLink({ active: true }) : sidebarLink()`).
- Every plain `<button>` gets the button look from `globalCss`, `::before` (the hover sweep) and `::after` included.
  `all: "unset"` clears the button but not those, which then position themselves against the nearest positioned
  ancestor (once: a sidebar-tall highlight). For a button without a frame, use the `bareButton` recipe.
- `menu`'s `item` is for links and `<button>`s alike, so it starts with `all: "unset"` and hides `::before` /
  `::after` itself. The palette's input is `type="text"`: in a `type="search"`, the first Escape clears the text
  instead of closing the dialog.
- A document-wide `keydown` listener must not trust `event.key`: Chrome sends a keydown without one when a
  `<datalist>` suggestion (or autofill) is picked, which crashed the palette's Ctrl+K handler.
- `AppShell` keeps the drawer's state in its module (a page holds one shell), so `revealSidebar()` can open it from
  anywhere; it does nothing while the menu button is hidden (from `md`).
- `clip-path` (the buttons' cut corner) clips outlines too: focus rings on clipped elements use a negative
  `outlineOffset`.
- In dev, a component's code hot-reloads like the app's (the dev server runs from the workspace root). Its styles
  take a longer path: `watch.ts` rewrites `styled-system/` and `dist/panda/`, the app's `panda --watch` regenerates
  its CSS, and the page reloads it.
