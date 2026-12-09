// `= expression` in backticks, outside fenced code: a value computed in the note, shown in
// the text (Dataview's inline queries, written the same way). Shared by the renderer and the
// MCP's render_note, which replace each with its value, and by whoever lists them first.
//
//   Snik carries `= Encumbrance` kg per unit of strength, `= [[Party]].TotalGold` gold in all.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The expression of a code span's text, when it is a value (`= ...`); else null. */
function valueSource(code: string): string | null {
    const match = /^\s*=\s*([\s\S]*?)\s*$/.exec(code);
    return match && match[1] !== "" ? match[1]! : null;
}

/**
 * `text` with each `= value` code span (outside fences, within a line) replaced by what
 * `change` gives for its expression; `change` gets the span as written too, to keep it.
 */
export function replaceInlineValues(text: string, change: (source: string, whole: string) => string): string {
    const out: string[] = [];
    let fence: string | null = null;
    for (const line of text.split("\n")) {
        if (fence !== null) {
            out.push(line);
            const close = line.match(FENCE);
            if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length && line.trim() === close[1])
                fence = null;
            continue;
        }
        const open = line.match(FENCE);
        if (open) {
            fence = open[1]!;
            out.push(line);
            continue;
        }
        let result = "";
        let i = 0;
        while (i < line.length) {
            const tick = line.indexOf("`", i);
            if (tick === -1) {
                result += line.slice(i);
                break;
            }
            result += line.slice(i, tick);
            let run = 1;
            while (line[tick + run] === "`") run++;
            const end = line.indexOf("`".repeat(run), tick + run);
            if (end === -1) {
                // No closing run: the backticks are text.
                result += line.slice(tick, tick + run);
                i = tick + run;
                continue;
            }
            const whole = line.slice(tick, end + run);
            const source = valueSource(line.slice(tick + run, end));
            result += source === null ? whole : change(source, whole);
            i = end + run;
        }
        out.push(result);
    }
    return out.join("\n");
}

/** The expression of each `= value` in `text`, each once. */
export function inlineValueSources(text: string): string[] {
    const found = new Set<string>();
    replaceInlineValues(text, (source, whole) => {
        found.add(source);
        return whole;
    });
    return [...found];
}
