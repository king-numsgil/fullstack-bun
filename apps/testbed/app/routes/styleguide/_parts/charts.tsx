import { For } from "solid-js";
import { css } from "@/styled-system/css";
import { barList, chart, dataTable, kanban, meter, panel } from "@/styled-system/recipes";

const styles = {
    stack: css({ display: "grid", gap: "3" }),
};

/** The line chart's sample: y = x² / 10 from 0 to 10, in the frame's 1000 × 1000 units. */
const SAMPLES = Array.from({ length: 11 }, (_, x) => ({ x, y: (x * x) / 10 }));
const px = (x: number) => x * 100;
const py = (y: number) => 1000 - y * 100;
const PATH = SAMPLES.map(({ x, y }, i) => `${i === 0 ? "M" : "L"}${px(x)} ${py(y)}`).join("");

/** Meters with a label and a status, ranked bars, a line chart, a board: what notes draw. */
export function Charts() {
    const ok = meter({ level: "ok" });
    const warn = meter({ level: "mid" });
    const danger = meter({ level: "low" });
    const bars = barList();
    const line = chart();
    const board = kanban();
    const ranks = [
        ["Brine Court", 412],
        ["Salt Wardens", 260],
        ["Mud Tooth", 97],
    ] as const;
    const columns = [
        ["Rumored", ["The drowned bell", "A king's tooth"]],
        ["Confirmed", ["Salt under the chapel"]],
    ] as const;
    return (
        <section id="sg-charts" class={panel()}>
            <h3>Charts</h3>
            <div class={styles.stack}>
                <div class={ok.root}>
                    <span class={ok.header}>
                        <span class={ok.label}>Rations</span>
                        <span class={ok.value}>12 / 20 days</span>
                    </span>
                    <span
                        class={ok.track}
                        role="meter"
                        aria-label="Rations"
                        aria-valuenow={12}
                        aria-valuemin={0}
                        aria-valuemax={20}
                    >
                        <span class={ok.fill} style={{ width: "60%" }} />
                    </span>
                </div>
                <div class={warn.root}>
                    <span class={warn.header}>
                        <span class={warn.label}>Load</span>
                        <span class={warn.value}>45 / 50 kg</span>
                        <span class={warn.status}>
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                aria-hidden="true"
                            >
                                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
                                <path d="M12 9v4" />
                                <path d="M12 17h.01" />
                            </svg>
                            Warning
                        </span>
                    </span>
                    <span
                        class={warn.track}
                        role="meter"
                        aria-label="Load"
                        aria-valuenow={45}
                        aria-valuemin={0}
                        aria-valuemax={50}
                    >
                        <span class={warn.fill} style={{ width: "90%" }} />
                    </span>
                </div>
                <div class={danger.root}>
                    <span class={danger.header}>
                        <span class={danger.label}>Lamp oil</span>
                        <span class={danger.value}>1 / 10</span>
                        <span class={danger.status}>
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                aria-hidden="true"
                            >
                                <path d="M12 16h.01" />
                                <path d="M12 8v4" />
                                <path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z" />
                            </svg>
                            Danger
                        </span>
                    </span>
                    <span
                        class={danger.track}
                        role="meter"
                        aria-label="Lamp oil"
                        aria-valuenow={1}
                        aria-valuemin={0}
                        aria-valuemax={10}
                    >
                        <span class={danger.fill} style={{ width: "10%" }} />
                    </span>
                </div>

                <ul class={bars.root} aria-label="Members">
                    <For each={ranks}>
                        {([name, count]) => (
                            <li class={bars.row}>
                                <a class={bars.label} href="#sg-charts">
                                    {name}
                                </a>
                                <span class={bars.track}>
                                    <span class={bars.fill} style={{ width: `${(count / 412) * 100}%` }} />
                                </span>
                                <span class={bars.value}>{count}</span>
                            </li>
                        )}
                    </For>
                </ul>

                <figure class={line.root}>
                    <div class={line.header}>
                        <span class={line.title}>Tide height</span>
                        <span class={line.axisLabel}>Metres</span>
                    </div>
                    <div class={line.frame} role="img" aria-label="Tide height, from hour 0 to 10">
                        <svg class={line.plot} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
                            <For each={[0, 2, 4, 6, 8, 10]}>
                                {(y) => <line class={line.grid} x1="0" x2="1000" y1={py(y)} y2={py(y)} />}
                            </For>
                            <path class={line.line} d={PATH} />
                            <For each={SAMPLES}>
                                {({ x, y }) => (
                                    <rect class={line.hit} x={Math.max(0, px(x) - 50)} y="0" width="100" height="1000">
                                        <title>{`Hour ${x} · ${y} m`}</title>
                                    </rect>
                                )}
                            </For>
                        </svg>
                        <For each={[0, 2, 4, 6, 8, 10]}>
                            {(y) => (
                                <span class={line.yTick} style={{ top: `${py(y) / 10}%` }}>
                                    {y}
                                </span>
                            )}
                        </For>
                        <For each={[0, 2, 4, 6, 8, 10]}>
                            {(x) => (
                                <span class={line.xTick} style={{ left: `${px(x) / 10}%` }}>
                                    {x}
                                </span>
                            )}
                        </For>
                        <span class={line.end} style={{ top: "0%" }}>
                            10
                        </span>
                    </div>
                    <span class={line.axisLabel}>Hour</span>
                    <details class={line.table}>
                        <summary>Values</summary>
                        <div>
                            <table class={dataTable()}>
                                <thead>
                                    <tr>
                                        <th data-num>Hour</th>
                                        <th data-num>Metres</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <For each={SAMPLES}>
                                        {({ x, y }) => (
                                            <tr>
                                                <td data-num>{x}</td>
                                                <td data-num>{y}</td>
                                            </tr>
                                        )}
                                    </For>
                                </tbody>
                            </table>
                        </div>
                    </details>
                </figure>

                <div class={board.root}>
                    <For each={columns}>
                        {([name, cards]) => (
                            <section class={board.column}>
                                <header class={board.header}>
                                    <span>{name}</span>
                                    <span class={board.count}>{cards.length}</span>
                                </header>
                                <ul class={board.cards}>
                                    <For each={cards}>
                                        {(card) => (
                                            <li>
                                                <a class={board.card} href="#sg-charts">
                                                    <span class={board.cardTitle}>{card}</span>
                                                    <span class={board.cardValues}>The Salt Marches</span>
                                                </a>
                                            </li>
                                        )}
                                    </For>
                                </ul>
                            </section>
                        )}
                    </For>
                </div>
            </div>
        </section>
    );
}
