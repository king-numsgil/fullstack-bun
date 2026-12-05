import { Title } from "@solidjs/meta";
import { Outlet } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";

const styles = {
    page: css({ display: "grid", gap: "6", maxWidth: "prose" }),
    hint: css({ color: "muted", margin: "0" }),
};

/**
 * /pathfinder/spells: the spell list, with a spell open under it. A stand-in until the list
 * and its filters are ported from the old app.
 */
export default function SpellsPage() {
    return (
        <section class={styles.page}>
            <Title>Spells · numsgil.co</Title>
            <h2>Spells</h2>
            <p class={styles.hint}>The list and its filters come next. Until then, find a spell by name with Ctrl+K.</p>
            <Outlet />
        </section>
    );
}
