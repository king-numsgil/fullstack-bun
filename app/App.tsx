import { css } from "../styled-system/css";
import { Outlet } from "../framework/router/router.tsx";
import { Link } from "./routes.ts";

const styles = {
    page: css({
        fontFamily: "sans",
        padding: "8",
    }),
    title: css({
        color: "title",
    }),
    nav: css({
        display: "flex",
        gap: "4",
        marginBlock: "4",
        "& a[aria-current=page]": { fontWeight: "bold" },
    }),
};

/** Root layout: every page renders in its <Outlet />. */
export function App() {
    return (
        <main class={styles.page}>
            <h1 class={styles.title}>fullstack-bun</h1>
            <nav class={styles.nav}>
                <Link href="/">Home</Link>
                <Link href="/todos">Todos</Link>
            </nav>
            <Outlet fallback={<p>Loading…</p>} />
        </main>
    );
}
