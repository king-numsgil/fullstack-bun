import { Title } from "@solidjs/meta";
import { Show } from "solid-js";
import { Outlet, type RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { location } from "@/app/router.ts";
import { SpaceBar } from "./_parts/space-bar.tsx";
import { SpaceHome } from "./_parts/space-home.tsx";
import type { load } from "./route.ts";

const styles = {
    page: css({ display: "grid", gap: "6" }),
};

/**
 * /spaces/:spaceId: a frame for the space's pages. Its front page (`_parts/space-home.tsx`)
 * has the big name, the settings and the space's dashboard; a note, the editor and the
 * members open under a breadcrumb bar instead. The notes themselves are in the app's sidebar.
 */
export default function SpacePage(props: RouteProps<"/spaces/:spaceId", ReturnType<typeof load>>) {
    const space = () => props.data.space();
    const onFrontPage = () => location().pathname.replace(/\/$/, "") === `/spaces/${props.params.spaceId}`;

    return (
        <div class={styles.page}>
            <Title>{space().name} · numsgil.co</Title>
            <Show when={!onFrontPage()}>
                <SpaceBar
                    spaceId={props.params.spaceId}
                    name={space().name}
                    tree={props.data.tree()}
                    canEdit={space().role !== "reader"}
                />
            </Show>
            <Outlet
                fallback={<p>Loading…</p>}
                empty={<SpaceHome spaceId={props.params.spaceId} space={space()} tree={props.data.tree()} />}
            />
        </div>
    );
}
