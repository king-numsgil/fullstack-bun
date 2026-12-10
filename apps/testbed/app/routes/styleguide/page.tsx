import { Logo } from "@numsgil/design";
import { Title } from "@solidjs/meta";
import { css } from "@/styled-system/css";
import { panel, tag } from "@/styled-system/recipes";
import { Charts } from "./_parts/charts.tsx";
import { ControlPanel } from "./_parts/control-panel.tsx";
import { Buttons, Fields, Status } from "./_parts/controls.tsx";
import { Dialog } from "./_parts/dialog.tsx";
import { Initiative } from "./_parts/initiative.tsx";
import { LightboxSection } from "./_parts/lightbox.tsx";
import { Menus } from "./_parts/menus.tsx";
import { Palette, Type } from "./_parts/palette.tsx";
import { Sidebar } from "./_parts/sidebar.tsx";
import { Toasts } from "./_parts/toasts.tsx";

const styles = {
    page: css({ display: "grid", gap: "4" }),
    intro: css({ display: "grid", gap: "2", maxWidth: "prose", "& *": { margin: "0" } }),
    title: css({ display: "flex", alignItems: "center", gap: "3" }),
    lead: css({ color: "muted" }),
    grid: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "minmax(0, 1fr)",
        md: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1.5" }),
    prose: css({ textStyle: "prose", maxWidth: "prose", display: "grid", gap: "3", "& p": { margin: "0" } }),
    meta: css({ fontSize: "sm", color: "muted" }),
};

/** /styleguide: the Numsgil design system (@numsgil/design), every piece on one page. */
export default function StyleGuide() {
    return (
        <div class={styles.page}>
            <Title>Style guide</Title>
            <header class={styles.intro}>
                <h2 class={styles.title}>
                    <Logo height={48} />
                    Numsgil
                </h2>
                <p class={styles.lead}>
                    The framework's design system: Vanguard's frame, Ledger's soul. Tokens, recipes and global styles
                    live in its own package, @numsgil/design, with the goblin logo; the toggle in the bar flips light
                    and dark.
                </p>
            </header>
            <div class={styles.grid}>
                <article class={panel({ marker: "top" })}>
                    <span class={styles.meta}>notes / regions · edited 2 days ago</span>
                    <h2>The Salt Marches</h2>
                    <div class={styles.tags}>
                        <span class={tag()}>canon</span>
                        <span class={tag({ tone: "gold" })}>region</span>
                        <span class={tag({ tone: "muted" })}>GM only</span>
                    </div>
                    <div class={styles.prose}>
                        <p>
                            Nobody farms the Salt Marches twice. The first harvest comes up white and bitter, and by the
                            second spring the ground has eaten the fence posts down to the waterline.
                        </p>
                        <p>
                            The goblins of the <a href="#sg-initiative">Brine Court</a> claim they were here first,
                            which is true, and that they own it, which depends on who you ask and how many of them are
                            listening. Their kings rarely last a season; each one is crowned by the goblin who removed
                            the last.
                        </p>
                    </div>
                </article>
                <Initiative />
                <Buttons />
                <Fields />
                <Status />
                <Charts />
                <ControlPanel />
                <Dialog />
                <LightboxSection />
                <Menus />
                <Toasts />
                <Sidebar />
                <Type />
            </div>
            <Palette />
        </div>
    );
}
