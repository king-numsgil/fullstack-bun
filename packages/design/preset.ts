import { definePreset } from "@pandacss/dev";
import { colors, shadows } from "./colors.ts";
import { conditions } from "./conditions.ts";
import { globalCss } from "./global.ts";
import { keyframes } from "./keyframes.ts";
import { alert } from "./recipes/alert.ts";
import { button } from "./recipes/button.ts";
import { dataTable } from "./recipes/data-table.ts";
import { dialog } from "./recipes/dialog.ts";
import { field } from "./recipes/field.ts";
import { meter } from "./recipes/meter.ts";
import { navLink } from "./recipes/nav-link.ts";
import { panel } from "./recipes/panel.ts";
import { tag } from "./recipes/tag.ts";
import { toggleSwitch } from "./recipes/toggle-switch.ts";
import { breakpoints, tokens } from "./tokens.ts";
import { textStyles } from "./type.ts";

/**
 * Numsgil, the framework's design system, as a Panda preset: square cuts, tracked
 * uppercase interface, a soft serif for reading, goblin green on dark forest.
 *
 * Apps do not use it directly: `panda lib` (this package's panda.config.ts) bundles it
 * with `@pandacss/preset-base` into dist/panda/, and an app writes
 * `designSystem: "@numsgil/design"`. No preset-panda: with `strictTokens`, only what is
 * defined here can be used, so the palette and scales stay the system's own.
 *
 * Recipes reach apps as `@/styled-system/recipes` (`button`, `field`, `panel`, `tag`,
 * `alert`, `toggleSwitch`, `dataTable`, `meter`, `navLink`, `dialog`), and this package's
 * components as `@numsgil/design/recipes`. The app also needs the fonts
 * (`@numsgil/design/fonts`). The `/styleguide` page shows all of it.
 */
export const numsgil = definePreset({
    name: "numsgil",
    conditions: { extend: conditions },
    globalCss,
    theme: {
        breakpoints,
        keyframes,
        tokens,
        semanticTokens: { colors, shadows },
        textStyles,
        recipes: { button, panel, tag, toggleSwitch, dataTable, navLink },
        slotRecipes: { field, alert, meter, dialog },
    },
});
