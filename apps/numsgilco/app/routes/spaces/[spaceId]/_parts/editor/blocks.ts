// Blocks in the editor (app/markdown/blocks.ts, the parser the server uses): each line
// inside a `:::` container gets a bar per level of nesting, a callout's lines its tone's bar
// and tint, and the `:::` lines themselves are muted. The contents stay editable source;
// how a construct really looks is in the Preview pane.
import { StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { calloutTone, type CalloutTone } from "@/app/markdown/callouts.ts";

/** Named fences look like code here (CodeMirror highlights them); only containers and callouts are drawn. */
const NO_FENCES: ReadonlySet<string> = new Set();
const CLOSE = /^ {0,3}:{3,}\s*$/;
const STEP_REM = 0.75;

const color = (name: string) => `var(--colors-${name})`;
const TINT: Record<CalloutTone, string> = {
    sky: color("raised"),
    accent: color("accent-soft"),
    gold: color("gold-soft"),
    danger: color("danger-soft"),
    rose: color("raised"),
    muted: color("raised"),
};
const BAR: Record<CalloutTone, string> = {
    sky: color("sky"),
    accent: color("accent"),
    gold: color("gold"),
    danger: color("danger"),
    rose: color("rose"),
    muted: color("line"),
};

interface LineLook {
    depth: number;
    tone: CalloutTone | null;
    head: boolean;
    mark: boolean;
}

function build(state: EditorState): DecorationSet {
    const doc = state.doc;
    const looks = new Map<number, LineLook>();
    const look = (n: number) => {
        let found = looks.get(n);
        if (!found) {
            found = { depth: 0, tone: null, head: false, mark: false };
            looks.set(n, found);
        }
        return found;
    };

    const visit = (source: string, offset: number, depth: number) => {
        for (const block of findBlocks(source, NO_FENCES)) {
            const first = doc.lineAt(offset + block.from).number;
            const last = doc.lineAt(offset + block.to).number;
            if (block.kind === "callout") {
                const tone = calloutTone(block.name);
                for (let n = first; n <= last; n++) {
                    const line = look(n);
                    line.depth = Math.max(line.depth, depth);
                    line.tone = tone;
                }
                look(first).head = true;
                continue;
            }
            for (let n = first; n <= last; n++) {
                const line = look(n);
                line.depth = Math.max(line.depth, depth + 1);
            }
            look(first).mark = true;
            if (last > first && CLOSE.test(doc.line(last).text)) look(last).mark = true;
            if (block.kind === "container") visit(block.content, offset + block.contentFrom, depth + 1);
        }
    };
    visit(doc.toString(), 0, 0);

    const decorations: Range<Decoration>[] = [];
    for (const [n, line] of [...looks].sort(([a], [b]) => a - b)) {
        const layers: string[] = [];
        // One bar per level of nesting, then the callout's bar and tint over the rest.
        for (let level = 0; level < line.depth; level++) {
            layers.push(
                `linear-gradient(${color("line")}, ${color("line")}) ${level * STEP_REM}rem 0 / 3px 100% no-repeat`,
            );
        }
        const inset = line.depth + (line.tone ? 1 : 0);
        if (line.tone) {
            const at = `${line.depth * STEP_REM}rem`;
            layers.push(`linear-gradient(${BAR[line.tone]}, ${BAR[line.tone]}) ${at} 0 / 3px 100% no-repeat`);
            layers.push(`linear-gradient(${TINT[line.tone]}, ${TINT[line.tone]}) ${at} 0 / 100% 100% no-repeat`);
        }
        const classes = ["cm-block-line"];
        if (line.mark) classes.push("cm-block-mark");
        if (line.head && line.tone) classes.push("cm-callout-head", `cm-callout-${line.tone}`);
        decorations.push(
            Decoration.line({
                class: classes.join(" "),
                attributes: {
                    style: `padding-left: calc(6px + ${inset * STEP_REM}rem); background: ${layers.join(", ")};`,
                },
            }).range(doc.line(n).from),
        );
    }
    return Decoration.set(decorations);
}

export const blockLines = StateField.define<DecorationSet>({
    create: build,
    update: (value, transaction) => (transaction.docChanged ? build(transaction.state) : value),
    provide: (field) => EditorView.decorations.from(field),
});
