import { Title } from "@solidjs/meta";
import { For } from "solid-js";
import type { RouteProps } from "@/framework/router/router.tsx";
import type { load } from "./route.ts";

/** /users: the "Manage users" page, for admins. Roles are changed with `bun run set-role`. */
export default function UsersPage(props: RouteProps<"/users", ReturnType<typeof load>>) {
    return (
        <section>
            <Title>Users</Title>
            <ul id="users">
                <For each={props.data()}>
                    {(user) => (
                        <li data-role={user.role}>
                            {user.username} ({user.role})
                        </li>
                    )}
                </For>
            </ul>
        </section>
    );
}
