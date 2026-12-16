import { definePreset } from "@pandacss/dev";
import { colors, shadows } from "./colors.ts";
import { conditions } from "./conditions.ts";
import { globalCss } from "./global.ts";
import { keyframes } from "./keyframes.ts";
import { alert } from "./recipes/alert.ts";
import { bareButton } from "./recipes/bare-button.ts";
import { barList } from "./recipes/bar-list.ts";
import { button } from "./recipes/button.ts";
import { chart } from "./recipes/chart.ts";
import { combobox } from "./recipes/combobox.ts";
import { controlPanel } from "./recipes/control-panel.ts";
import { dataTable } from "./recipes/data-table.ts";
import { dialog } from "./recipes/dialog.ts";
import { field } from "./recipes/field.ts";
import { kanban } from "./recipes/kanban.ts";
import { knob } from "./recipes/knob.ts";
import { menu } from "./recipes/menu.ts";
import { meter } from "./recipes/meter.ts";
import { navLink } from "./recipes/nav-link.ts";
import { panel } from "./recipes/panel.ts";
import { sidebarLink } from "./recipes/sidebar-link.ts";
import { slider } from "./recipes/slider.ts";
import { tag } from "./recipes/tag.ts";
import { toast } from "./recipes/toast.ts";
import { toggleSwitch } from "./recipes/toggle-switch.ts";
import { breakpoints, tokens } from "./tokens.ts";
import { textStyles } from "./type.ts";

/**
 * Numsgil, the framework's design system, as a Panda preset: square cuts, tracked
 * uppercase interface, a soft serif for titles, goblin green on dark forest.
 *
 * Apps do not use it directly: `panda lib` (this package's panda.config.ts) bundles it
 * with `@pandacss/preset-base` into dist/panda/, and an app writes
 * `designSystem: "@numsgil/design"`. No preset-panda: with `strictTokens`, only what is
 * defined here can be used, so the palette and scales stay the system's own.
 *
 * Recipes reach apps as `@/styled-system/recipes` (`button`, `bareButton`, `field`, `panel`, `tag`,
 * `alert`, `toggleSwitch`, `slider`, `knob`, `controlPanel`, `dataTable`, `meter`, `barList`, `chart`,
 * `kanban`, `navLink`, `sidebarLink`, `dialog`, `menu`, `toast`), and this package's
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
        recipes: { button, bareButton, panel, tag, toggleSwitch, slider, dataTable, navLink, sidebarLink },
        slotRecipes: {
            field,
            alert,
            meter,
            barList,
            chart,
            kanban,
            knob,
            controlPanel,
            dialog,
            menu,
            toast,
            combobox,
        },
    },
});
