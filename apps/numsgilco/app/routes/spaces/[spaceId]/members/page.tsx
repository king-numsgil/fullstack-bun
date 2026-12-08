import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, button, dataTable, field, panel, tag } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";
import type { load } from "./route.ts";

const styles = {
    box: css({ display: "grid", gap: "4" }),
    form: css({
        display: "grid",
        gap: "3",
        alignItems: "end",
        gridTemplateColumns: "minmax(0, 1fr)",
        sm: { gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr) auto" },
    }),
    hint: css({ color: "muted", margin: "0", maxWidth: "prose" }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2", justifyContent: "end" }),
};

const ROLE_HINT =
    "Editors read and write every note. Readers see the notes set to all members, and those shared with them.";

/** /spaces/:spaceId/members: who is in the space. The owner adds, changes and removes people. */
export default function MembersPage(props: RouteProps<"/spaces/:spaceId/members", ReturnType<typeof load>>) {
    const space = () => props.data.space();
    const owner = () => space().role === "owner";
    // From the URL, for event handlers: a live query read there throws while it refetches.
    const spaceId = () => props.params.spaceId;
    const [username, setUsername] = createSignal("");
    const [role, setRole] = createSignal<"editor" | "reader">("reader");
    const [error, setError] = createSignal<string | null>(null);
    const f = field();

    async function attempt(action: () => Promise<unknown>) {
        setError(null);
        try {
            await action();
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    async function add(event: SubmitEvent) {
        event.preventDefault();
        await attempt(async () => {
            await rpc.api.spaces.members.add({ spaceId: spaceId(), username: username(), role: role() });
            setUsername("");
        });
    }

    return (
        <section id="members" class={`${panel({ marker: "none" })} ${styles.box}`}>
            <Title>Members · {space().name} · numsgil.co</Title>
            <h3>Members</h3>
            <p class={styles.hint}>{ROLE_HINT}</p>
            <table class={dataTable()}>
                <thead>
                    <tr>
                        <th>Who</th>
                        <th>Role</th>
                        <Show when={owner()}>
                            <th />
                        </Show>
                    </tr>
                </thead>
                <tbody id="member-rows">
                    <For each={props.data.members()}>
                        {(member) => (
                            <tr data-username={member.username}>
                                <td>{member.username}</td>
                                <td>
                                    <span class={tag({ tone: member.role === "reader" ? "muted" : "accent" })}>
                                        {member.role}
                                    </span>
                                </td>
                                <Show when={owner()}>
                                    <td>
                                        <Show when={member.role !== "owner"}>
                                            <div class={styles.actions}>
                                                <button
                                                    type="button"
                                                    class={button({ size: "sm" })}
                                                    onClick={() =>
                                                        void attempt(() =>
                                                            rpc.api.spaces.members.update({
                                                                spaceId: spaceId(),
                                                                userId: member.userId,
                                                                role: member.role === "reader" ? "editor" : "reader",
                                                            }),
                                                        )
                                                    }
                                                >
                                                    Make {member.role === "reader" ? "editor" : "reader"}
                                                </button>
                                                <button
                                                    type="button"
                                                    class={button({ tone: "danger", size: "sm" })}
                                                    onClick={() =>
                                                        void attempt(() =>
                                                            rpc.api.spaces.members.remove({
                                                                spaceId: spaceId(),
                                                                userId: member.userId,
                                                            }),
                                                        )
                                                    }
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        </Show>
                                    </td>
                                </Show>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
            <Show when={owner()}>
                <form class={styles.form} onSubmit={add}>
                    <div class={f.root}>
                        <label class={f.label} for="member-username">
                            Add someone by username
                        </label>
                        <input
                            {...noAutofill}
                            id="member-username"
                            required
                            value={username()}
                            onInput={(event) => setUsername(event.currentTarget.value)}
                        />
                    </div>
                    <div class={f.root}>
                        <label class={f.label} for="member-role">
                            As
                        </label>
                        <select
                            {...noAutofill}
                            id="member-role"
                            onChange={(event) => setRole(event.currentTarget.value === "editor" ? "editor" : "reader")}
                        >
                            <option value="reader" selected={role() === "reader"}>
                                Reader
                            </option>
                            <option value="editor" selected={role() === "editor"}>
                                Editor
                            </option>
                        </select>
                    </div>
                    <button id="member-add" type="submit" class={button({ tone: "primary" })}>
                        Add
                    </button>
                </form>
            </Show>
            <Show when={error()}>
                <p id="members-error" class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
        </section>
    );
}
