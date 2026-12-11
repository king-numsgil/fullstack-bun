import { Copy, Trash2 } from "@lucide/solid";
import { createEffect, createSignal, Errored, For, Loading, Show } from "solid-js";
import { toast } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, dialog } from "@/styled-system/recipes";
import { rpc } from "@/app/rpc.ts";
import type { GalleryCall, Generation, Render } from "@/server/renders/store.ts";

const styles = {
    root: css({ display: "grid", gap: "4", fontSize: "sm" }),
    label: css({ textStyle: "label", fontSize: "xs", color: "muted", margin: "0" }),
    prompt: css({ margin: "0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }),
    facts: css({
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        columnGap: "3",
        rowGap: "1",
        margin: "0",
        "& dt": { color: "muted" },
        "& dd": { margin: "0", overflowWrap: "anywhere" },
    }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
};

/** "a, b (0.8)": LoRAs or embeddings with their weights. */
const weighted = (list: unknown): string | null => {
    if (!Array.isArray(list) || list.length === 0) return null;
    return list
        .map((item: { model?: unknown; weight?: unknown }) =>
            item.weight === 1 || item.weight === undefined
                ? String(item.model)
                : `${String(item.model)} (${String(item.weight)})`,
        )
        .join(", ");
};

/** The call's settings, as label and value, those it has. */
function facts(call: Generation, render: Render): [string, string][] {
    const p = call.params as Record<string, unknown>;
    const upscale = p.upscale as {
        upscaler?: string;
        scale?: number;
        steps?: number;
        denoisingStrength?: number;
    } | null;
    const all: [string, string | null][] = [
        ["Made", call.createdAt.toLocaleString()],
        ["From", call.clientHost ?? "numsgil.co"],
        ["Model", call.model],
        ["Size", `${render.width} × ${render.height}`],
        ["Seed", render.seed],
        ["Steps", p.steps === undefined ? null : String(p.steps)],
        ["CFG", p.cfgScale === undefined ? null : String(p.cfgScale)],
        ["Sampler", typeof p.sampler === "string" ? p.sampler : null],
        ["CLIP skip", p.clipSkip === undefined ? null : String(p.clipSkip)],
        ["LoRAs", weighted(p.loras)],
        ["Embeddings", weighted(p.embeddings)],
        [
            "Upscale",
            upscale
                ? `${upscale.upscaler} × ${upscale.scale}, ${upscale.steps} steps, denoise ${upscale.denoisingStrength}`
                : null,
        ],
    ];
    return all.filter((fact): fact is [string, string] => fact[1] !== null && fact[1] !== "");
}

/** What a delete took away: a render's id, or a call's. */
export interface Removed {
    id: string;
}

/**
 * The lightbox's panel in the Gallery: what made the render shown (fetched when the panel
 * opens: the grid's list has no prompts), Copy prompt, and its two deletes (this render; the
 * whole call), each confirmed first; `onRemoved` takes what went out of the grid.
 */
export function RenderInfo(props: { call: GalleryCall; render: Render; onRemoved: (removed: Removed) => void }) {
    const d = dialog();
    let confirmBox: HTMLDialogElement | undefined;
    const [asking, setAsking] = createSignal<"render" | "call">("render");
    const others = () => props.call.renders.length;
    const details = createLiveQuery(rpc, "renders.getCall", () => ({ id: props.call.id }));
    // For Copy prompt: a handler must not read the live query (it throws while it refetches).
    let prompt: string | null = null;
    createEffect(
        () => details().prompt,
        (text) => {
            prompt = text;
        },
    );

    function ask(what: "render" | "call") {
        setAsking(what);
        if (!confirmBox) return;
        // The last answer stays on the dialog: Escape would repeat it.
        confirmBox.returnValue = "";
        confirmBox.showModal();
    }

    async function remove(answer: string) {
        if (answer !== "delete") return;
        // Read before the call: the panel may show another render once this one is gone.
        const id = asking() === "render" ? props.render.id : props.call.id;
        try {
            if (asking() === "render") await rpc.api.renders.remove({ id });
            else await rpc.api.renders.removeCall({ id });
            props.onRemoved({ id });
        } catch (error) {
            toast({ message: error instanceof Error ? error.message : "Deleting failed", tone: "danger" });
        }
    }

    async function copyPrompt() {
        if (prompt === null) return;
        try {
            await navigator.clipboard.writeText(prompt);
            toast({ message: "Prompt copied." });
        } catch {
            toast({ message: "The browser refused to copy.", tone: "warning" });
        }
    }

    return (
        <div class={styles.root} id="render-info">
            <Errored fallback={<p class={styles.label}>This render's details could not be loaded.</p>}>
                <Loading fallback={<p class={styles.label}>Loading…</p>}>
                    <div>
                        <p class={styles.label}>Prompt</p>
                        <p class={styles.prompt} id="render-prompt">
                            {details().prompt}
                        </p>
                    </div>
                    <Show when={details().negativePrompt}>
                        <div>
                            <p class={styles.label}>Negative prompt</p>
                            <p class={styles.prompt}>{details().negativePrompt}</p>
                        </div>
                    </Show>
                    <dl class={styles.facts}>
                        <For each={facts(details(), props.render)}>
                            {([label, value]) => (
                                <>
                                    <dt>{label}</dt>
                                    <dd>{value}</dd>
                                </>
                            )}
                        </For>
                    </dl>
                </Loading>
            </Errored>
            <div class={styles.actions}>
                <button type="button" class={button({ size: "sm" })} id="copy-prompt" onClick={copyPrompt}>
                    <Copy size={14} aria-hidden="true" /> Copy prompt
                </button>
                <button
                    type="button"
                    class={button({ size: "sm", tone: "danger" })}
                    id="delete-render"
                    onClick={() => ask("render")}
                >
                    <Trash2 size={14} aria-hidden="true" /> Delete render
                </button>
                <Show when={others() > 1}>
                    <button
                        type="button"
                        class={button({ size: "sm", tone: "danger" })}
                        id="delete-call"
                        onClick={() => ask("call")}
                    >
                        <Trash2 size={14} aria-hidden="true" /> Delete all {others()}
                    </button>
                </Show>
            </div>
            <dialog
                ref={(element) => (confirmBox = element)}
                id="confirm-delete"
                class={d.root}
                closedby="any"
                onClose={(event) => void remove(event.currentTarget.returnValue)}
            >
                <form method="dialog" class={d.content}>
                    <h2 class={d.title}>
                        {asking() === "render"
                            ? "Delete this render?"
                            : `Delete this call and its ${others()} renders?`}
                    </h2>
                    <p>Its files are deleted for good. Notes that show it will show a placeholder.</p>
                    <div class={d.actions}>
                        <button value="">Cancel</button>
                        <button value="delete" class={button({ tone: "danger" })}>
                            Delete
                        </button>
                    </div>
                </form>
            </dialog>
        </div>
    );
}
