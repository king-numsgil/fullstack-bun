import { createSignal, For } from "solid-js";
import { css } from "@/styled-system/css";
import { button, dataTable, meter, panel } from "@/styled-system/recipes";

type Combatant = { id: string; init: number; name: string; role: string; max: number; ac: number };

// Example encounter: a party of four against three goblins.
const combatants: Combatant[] = [
    { id: "varra", init: 22, name: "Varra", role: "inquisitor", max: 38, ac: 19 },
    { id: "goblin-a", init: 19, name: "Goblin warrior A", role: "", max: 6, ac: 16 },
    { id: "tobble", init: 17, name: "Tobble", role: "alchemist", max: 24, ac: 15 },
    { id: "goblin-b", init: 14, name: "Goblin warrior B", role: "", max: 6, ac: 16 },
    { id: "edrick", init: 11, name: "Sir Edrick", role: "paladin", max: 44, ac: 22 },
    { id: "ysolde", init: 8, name: "Ysolde", role: "witch", max: 21, ac: 13 },
    { id: "goblin-c", init: 5, name: "Goblin warrior C", role: "", max: 6, ac: 16 },
];

const startingHp: Record<string, number> = {
    varra: 31,
    "goblin-a": 6,
    tobble: 12,
    "goblin-b": 2,
    edrick: 40,
    ysolde: 9,
    "goblin-c": 0,
};

type Result = { text: string; kind: "plain" | "good" | "bad" };

const styles = {
    head: css({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "3", flexWrap: "wrap" }),
    round: css({ textStyle: "mono", fontSize: "sm", color: "muted" }),
    scroll: css({ overflowX: "auto" }),
    down: css({ color: "muted", "& td:nth-child(2)": { textDecoration: "line-through" } }),
    role: css({ color: "muted", marginInlineStart: "1.5", fontSize: "sm" }),
    hp: css({ display: "flex", alignItems: "center", gap: "2", minWidth: "24" }),
    hpText: css({ textStyle: "mono", fontSize: "sm", minWidth: "10", textAlign: "end" }),
    actions: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    result: css({
        display: "inline-block",
        minWidth: "10",
        textStyle: "mono",
        fontSize: "xl",
        fontWeight: "bold",
        "&[data-pop]": { animation: "pop" },
        "&[data-kind=good]": { color: "accent" },
        "&[data-kind=bad]": { color: "danger" },
    }),
};

function level(hp: number, max: number): "ok" | "mid" | "low" {
    const ratio = hp / max;
    return ratio > 0.5 ? "ok" : ratio > 0.25 ? "mid" : "low";
}

/**
 * Sets a signal to null, then to `value` two frames later: an attribute that drives a CSS
 * animation must be seen gone by one style pass before it plays again.
 */
function replay<T>(set: (value: T | null) => void, value: T) {
    set(null);
    requestAnimationFrame(() => requestAnimationFrame(() => set(value)));
}

/**
 * The data table with everything that moves: the looping band on the current turn, a shake
 * when someone is hit, meters draining, a dice result popping in.
 */
export function Initiative() {
    const [hp, setHp] = createSignal(startingHp);
    const [current, setCurrent] = createSignal("goblin-a");
    const [hit, setHit] = createSignal<string | null>(null);
    const [result, setResult] = createSignal<Result | null>(null);
    const [round, setRound] = createSignal(2);

    const alive = () => combatants.filter((c) => (hp()[c.id] ?? 0) > 0);

    function next() {
        const living = alive();
        if (living.length === 0) {
            return;
        }
        const at = living.findIndex((c) => c.id === current());
        const following = living[(at + 1) % living.length] ?? living[0];
        if (following && at + 1 >= living.length) {
            setRound(round() + 1);
        }
        if (following) {
            setCurrent(following.id);
        }
    }

    function strike() {
        const id = current();
        const damage = 1 + Math.floor(Math.random() * 6);
        setHp({ ...hp(), [id]: Math.max(0, (hp()[id] ?? 0) - damage) });
        replay(setHit, id);
        replay(setResult, { text: `−${damage}`, kind: "bad" });
        if ((hp()[id] ?? 0) === 0) {
            setTimeout(next, 450);
        }
    }

    function roll() {
        const n = 1 + Math.floor(Math.random() * 20);
        replay(setResult, { text: String(n), kind: n === 20 ? "good" : n === 1 ? "bad" : "plain" });
    }

    function reset() {
        setHp(startingHp);
        setCurrent("goblin-a");
        setRound(2);
        setResult(null);
    }

    return (
        <section class={panel()}>
            <div class={styles.head}>
                <h3>Initiative</h3>
                <span class={styles.round}>round {round()}</span>
            </div>
            <div class={styles.scroll}>
                <table id="sg-initiative" class={dataTable()}>
                    <thead>
                        <tr>
                            <th data-num>Init</th>
                            <th>Combatant</th>
                            <th>HP</th>
                            <th data-num>AC</th>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={combatants}>
                            {(c) => {
                                const points = () => hp()[c.id] ?? 0;
                                const m = () => meter({ level: level(points(), c.max) });
                                return (
                                    <tr
                                        aria-current={current() === c.id ? "true" : undefined}
                                        data-hit={hit() === c.id ? "" : undefined}
                                        class={points() === 0 ? styles.down : undefined}
                                    >
                                        <td data-num>{c.init}</td>
                                        <td>
                                            {c.name}
                                            {c.role ? <span class={styles.role}>{c.role}</span> : null}
                                        </td>
                                        <td>
                                            <div class={styles.hp}>
                                                <span class={m().track}>
                                                    <span
                                                        class={m().fill}
                                                        style={{ width: `${(points() / c.max) * 100}%` }}
                                                    />
                                                </span>
                                                <span class={styles.hpText}>
                                                    {points()}/{c.max}
                                                </span>
                                            </div>
                                        </td>
                                        <td data-num>{c.ac}</td>
                                    </tr>
                                );
                            }}
                        </For>
                    </tbody>
                </table>
            </div>
            <div class={styles.actions}>
                <button id="sg-next" type="button" class={button({ tone: "primary" })} onClick={next}>
                    Next turn
                </button>
                <button id="sg-hit" type="button" class={button()} onClick={strike}>
                    Hit 1d6
                </button>
                <button id="sg-roll" type="button" class={button()} onClick={roll}>
                    Roll d20
                </button>
                <button type="button" class={button({ tone: "ghost" })} onClick={reset}>
                    Reset
                </button>
                <output
                    class={styles.result}
                    aria-live="polite"
                    data-pop={result() ? "" : undefined}
                    data-kind={result()?.kind}
                >
                    {result()?.text ?? "–"}
                </output>
            </div>
        </section>
    );
}
