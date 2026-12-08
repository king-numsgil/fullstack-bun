import { For } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { bareButton, tag } from "@/styled-system/recipes";

const styles = {
    root: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5" }),
    chip: css({ display: "inline-flex", alignItems: "center", gap: "1" }),
    remove: css({ color: "muted", _hover: { color: "fg" } }),
    input: css({ flex: "1", minWidth: "[8rem]" }),
};

/** A tag as the server keeps it: no leading #, trimmed. */
const clean = (raw: string) => raw.trim().replace(/^#+/, "").trim();

/**
 * Tags as chips. Typing a comma or Enter turns what was typed into a tag, Backspace in the
 * empty field takes the last one back, and the space's other tags are offered as you type.
 * `pending` is the text not yet turned into a tag: saving includes it.
 */
export function TagInput(props: {
    id: string;
    tags: string[];
    setTags: (tags: string[]) => void;
    pending: string;
    setPending: (text: string) => void;
    suggestions: readonly string[];
}) {
    const listId = `${props.id}-suggestions`;

    /** Adds several at once: a signal set twice in one go would read its old value the second time. */
    function add(...raw: string[]) {
        const next = [...props.tags];
        for (const name of raw.map(clean)) {
            if (name !== "" && !next.some((t) => t.toLowerCase() === name.toLowerCase())) next.push(name);
        }
        if (next.length !== props.tags.length) props.setTags(next);
    }

    return (
        <div class={styles.root}>
            <For each={props.tags}>
                {(name) => (
                    <span class={`${tag({ tone: "sky" })} ${styles.chip}`}>
                        {name}
                        <button
                            type="button"
                            class={`${bareButton()} ${styles.remove}`}
                            aria-label={`Remove the tag ${name}`}
                            onClick={() => props.setTags(props.tags.filter((t) => t !== name))}
                        >
                            ×
                        </button>
                    </span>
                )}
            </For>
            <input
                {...noAutofill}
                id={props.id}
                class={styles.input}
                list={listId}
                placeholder={props.tags.length === 0 ? "character, chapter 2…" : "Add a tag"}
                aria-label="Tags"
                value={props.pending}
                onInput={(event) => {
                    const parts = event.currentTarget.value.split(",");
                    const rest = parts.pop() ?? "";
                    add(...parts);
                    props.setPending(rest.trimStart());
                }}
                onKeyDown={(event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        add(props.pending);
                        props.setPending("");
                    } else if (event.key === "Backspace" && props.pending === "" && props.tags.length > 0) {
                        props.setPending(props.tags[props.tags.length - 1]!);
                        props.setTags(props.tags.slice(0, -1));
                        event.preventDefault();
                    }
                }}
            />
            <datalist id={listId}>
                <For
                    each={props.suggestions.filter((s) => !props.tags.some((t) => t.toLowerCase() === s.toLowerCase()))}
                >
                    {(name) => <option value={name} />}
                </For>
            </datalist>
        </div>
    );
}
