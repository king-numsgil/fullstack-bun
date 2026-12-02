import { SidebarSection } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { panel, sidebarLink } from "@/styled-system/recipes";

const styles = {
    frame: css({
        width: "sidebar",
        maxWidth: "full",
        paddingInline: "2",
        background: "surface",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
    }),
    meta: css({ fontSize: "sm", color: "muted", maxWidth: "prose" }),
};

/**
 * The sidebar of `AppShell` (an app's frame: a top bar over a sidebar and the page, the
 * sidebar becoming a drawer on small screens). The shell itself takes the whole page, so
 * only its sidebar's pieces are shown here; apps/numsgilco uses it.
 */
export function Sidebar() {
    return (
        <article id="sg-sidebar" class={panel()}>
            <h3>Sidebar</h3>
            <p class={styles.meta}>
                AppShell's sidebar: SidebarSection groups, sidebarLink rows. The current page gets the marker and a soft
                background; active marks a page below it.
            </p>
            <nav class={styles.frame} aria-label="Sidebar sample">
                <SidebarSection>
                    <a href="#sg-sidebar" class={sidebarLink()}>
                        Spaces
                    </a>
                </SidebarSection>
                <SidebarSection title="Your spaces">
                    <a href="#sg-sidebar" class={sidebarLink({ active: true })}>
                        The Salt Marches (active)
                    </a>
                    <a href="#sg-sidebar" class={sidebarLink()} aria-current="page">
                        Brine Court (current page)
                    </a>
                    <a href="#sg-sidebar" class={sidebarLink()}>
                        Game design document
                    </a>
                </SidebarSection>
            </nav>
        </article>
    );
}
