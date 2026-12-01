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
 * Use it *instead of* `@pandacss/preset-panda` (keep `@pandacss/preset-base`, which brings
 * the utilities and conditions): with `strictTokens`, only what is defined here can be
 * used, so the palette and scales stay the system's own.
 *
 * Recipes come from `@/styled-system/recipes` (`button`, `field`, `panel`, `tag`, `alert`,
 * `toggleSwitch`, `dataTable`, `meter`, `navLink`, `dialog`). The app also needs the fonts
 * (`@numsgil/framework/design/fonts`) and, for the theme toggle, `@numsgil/framework/design/theme`.
 * The `/styleguide` page shows all of it.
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
