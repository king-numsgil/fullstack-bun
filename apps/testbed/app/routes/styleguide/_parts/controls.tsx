import { createSignal } from "solid-js";
import { ChevronIcon, MenuIcon, PencilIcon } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, bareButton, button, field, meter, panel, tag, toggleSwitch } from "@/styled-system/recipes";

const styles = {
    row: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    fields: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "minmax(0, 1fr)",
        sm: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
    }),
    check: css({ display: "inline-flex", alignItems: "center", gap: "2", cursor: "pointer" }),
    stack: css({ display: "grid", gap: "2" }),
    meters: css({ display: "grid", gap: "2", "& div": { display: "flex", alignItems: "center", gap: "3" } }),
    meterLabel: css({ textStyle: "mono", fontSize: "sm", minWidth: "10" }),
};

/** Buttons in every tone, plus the small size and the disabled state. */
export function Buttons() {
    return (
        <section class={panel()}>
            <h3>Buttons</h3>
            <div class={styles.row}>
                <button type="button" class={button({ tone: "primary" })}>
                    Save note
                </button>
                <button type="button" class={button()}>
                    Preview
                </button>
                <button type="button" class={button({ tone: "ghost" })}>
                    Cancel
                </button>
                <button type="button" class={button({ tone: "danger" })}>
                    Delete
                </button>
                <button type="button" class={button()} disabled>
                    Archived
                </button>
            </div>
            <div class={styles.row}>
                <button type="button" class={button({ tone: "primary", size: "sm" })}>
                    Small
                </button>
                <button type="button" class={button({ size: "sm" })}>
                    Small
                </button>
                <button type="button">Plain &lt;button&gt;</button>
                <button type="button" class={button({ tone: "ghost", size: "sm" })} aria-label="Rename">
                    <PencilIcon />
                </button>
                <button type="button" class={button({ tone: "ghost", size: "sm" })} aria-label="Menu">
                    <MenuIcon />
                </button>
                {/* size "icon": square, for an icon alone (the bar's search, account and theme). */}
                <button type="button" class={button({ tone: "ghost", size: "icon" })} aria-label="Rename">
                    <PencilIcon size={18} />
                </button>
                <button type="button" class={button({ size: "icon" })} aria-label="Menu">
                    <MenuIcon />
                </button>
                <button type="button" class={button({ tone: "ghost", size: "sm" })} aria-label="Expand">
                    <ChevronIcon />
                </button>
                {/* bareButton: no frame, for a chevron or "…" in a line of text. */}
                <button type="button" class={bareButton()} aria-label="Expand">
                    <ChevronIcon />
                </button>
                <button type="button" class={bareButton()}>
                    All 40
                </button>
            </div>
        </section>
    );
}

/** Text fields, a select, an invalid field, a checkbox and a switch. */
export function Fields() {
    const f = field();
    const [secrets, setSecrets] = createSignal(true);
    return (
        <section class={panel()}>
            <h3>Fields</h3>
            <div class={styles.fields}>
                <div class={f.root}>
                    <label class={f.label} for="sg-title">
                        Title
                    </label>
                    <input id="sg-title" value="The Salt Marches" />
                </div>
                <div class={f.root}>
                    <label class={f.label} for="sg-visibility">
                        Who can see it
                    </label>
                    <select id="sg-visibility">
                        <option>Only me</option>
                        <option selected>My table</option>
                        <option>Anyone with the link</option>
                    </select>
                </div>
                <div class={f.root}>
                    <label class={f.label} for="sg-date">
                        Session date
                    </label>
                    <input id="sg-date" value="next friday" aria-invalid="true" aria-describedby="sg-date-error" />
                    <span class={f.error} id="sg-date-error">
                        Use a date like 2026-12-04.
                    </span>
                </div>
                <div class={f.root}>
                    <label class={f.label} for="sg-tags">
                        Tags
                    </label>
                    <input id="sg-tags" placeholder="region, faction…" aria-describedby="sg-tags-hint" />
                    <span class={f.hint} id="sg-tags-hint">
                        Separate tags with commas.
                    </span>
                </div>
            </div>
            <div class={styles.row}>
                <label class={styles.check}>
                    <input id="sg-notify" type="checkbox" checked /> Tell my table
                </label>
                <span class={styles.check}>
                    <button
                        id="sg-secrets"
                        type="button"
                        role="switch"
                        class={toggleSwitch()}
                        aria-checked={secrets() ? "true" : "false"}
                        aria-labelledby="sg-secrets-label"
                        onClick={() => setSecrets(!secrets())}
                    />
                    <span id="sg-secrets-label">Show GM secrets</span>
                </span>
            </div>
        </section>
    );
}

/** Tags, alerts and meters: the small status pieces. */
export function Status() {
    const danger = alert({ tone: "danger" });
    const warning = alert({ tone: "warning" });
    const ok = alert({ tone: "ok" });
    const full = meter({ level: "ok" });
    const half = meter({ level: "mid" });
    const low = meter({ level: "low" });
    return (
        <section class={panel()}>
            <h3>Status</h3>
            <div class={styles.row}>
                <span class={tag()}>canon</span>
                <span class={tag({ tone: "gold" })}>region</span>
                <span class={tag({ tone: "rose" })}>faction</span>
                <span class={tag({ tone: "sky" })}>needs a map</span>
                <span class={tag({ tone: "muted" })}>GM only</span>
            </div>
            <div class={styles.stack}>
                <div class={danger.root}>
                    <b class={danger.title}>Couldn't save</b>
                    You're offline. Your edits stay in this tab until you reconnect.
                </div>
                <div class={warning.root}>
                    <b class={warning.title}>Unsaved changes</b>
                    Leaving now drops the last two edits.
                </div>
                <div class={ok.root}>
                    <b class={ok.title}>Saved</b>
                    Your table can see it now.
                </div>
            </div>
            <div class={styles.meters}>
                <div>
                    <span class={styles.meterLabel}>31/38</span>
                    <span class={full.track}>
                        <span class={full.fill} style={{ width: "82%" }} />
                    </span>
                </div>
                <div>
                    <span class={styles.meterLabel}>9/21</span>
                    <span class={half.track}>
                        <span class={half.fill} style={{ width: "43%" }} />
                    </span>
                </div>
                <div>
                    <span class={styles.meterLabel}>2/6</span>
                    <span class={low.track}>
                        <span class={low.fill} style={{ width: "33%" }} />
                    </span>
                </div>
            </div>
        </section>
    );
}
