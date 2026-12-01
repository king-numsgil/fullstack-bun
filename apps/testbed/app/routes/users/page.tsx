import { Title } from "@solidjs/meta";
import { For } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router/router.tsx";
import { css } from "@/styled-system/css";
import { panel, tag } from "@/styled-system/recipes";
import type { load } from "./route.ts";

const styles = {
    list: css({
        display: "grid",
        "& li": {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            paddingBlock: "2",
            borderBottomWidth: "thin",
            borderBottomStyle: "solid",
            borderBottomColor: "line",
        },
        "& li:last-child": { borderBottomWidth: "none" },
    }),
};

/** /users: the "Manage users" page, for admins. Roles are changed with `bun run set-role`. */
export default function UsersPage(props: RouteProps<"/users", ReturnType<typeof load>>) {
    return (
        <section class={panel()}>
            <Title>Users</Title>
            <h3>Users</h3>
            <ul id="users" class={styles.list}>
                <For each={props.data()}>
                    {(user) => (
                        <li data-role={user.role}>
                            {user.username}{" "}
                            <span class={tag({ tone: user.role === "admin" ? "gold" : "muted" })}>{user.role}</span>
                        </li>
                    )}
                </For>
            </ul>
        </section>
    );
}
