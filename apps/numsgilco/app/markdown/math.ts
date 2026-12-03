// Where the math is in a note's Markdown: `$$...$$` (display) and `$...$` (inline), outside
// fenced code and backtick spans. Shared by the server's renderer and the editor's live
// preview, so both agree on what is math. Plain TypeScript: no Bun or DOM APIs.

export interface MathRange {
    /** Where the opening dollar is, in the source. */
    from: number;
    /** Just after the closing dollar. */
    to: number;
    tex: string;
    display: boolean;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Every piece of math in `source`, in order. */
export function findMath(source: string): MathRange[] {
    const found: MathRange[] = [];
    let fence: string | null = null;
    // The text between fences is scanned as one run, so a code span may cross lines.
    let runStart = 0;
    let offset = 0;
    const scanRun = (end: number) => {
        if (end > runStart) {
            scanText(source.slice(runStart, end), runStart, found);
        }
    };

    for (const line of source.split("\n")) {
        const lineEnd = offset + line.length;
        if (fence !== null) {
            const close = line.match(FENCE);
            if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length && line.trim() === close[1]) {
                fence = null;
                runStart = Math.min(lineEnd + 1, source.length);
            }
        } else {
            const open = line.match(FENCE);
            if (open) {
                // The run ends before this line's newline-separated start.
                scanRun(Math.max(offset - 1, runStart));
                fence = open[1]!;
            }
        }
        offset = lineEnd + 1;
    }
    if (fence === null) {
        scanRun(source.length);
    }
    return found;
}

/** The math in a run of text outside fenced code; inline code spans are left alone. */
function scanText(text: string, base: number, found: MathRange[]): void {
    let i = 0;
    while (i < text.length) {
        const char = text[i]!;
        if (char === "\\" && i + 1 < text.length) {
            // An escaped character, `\$` included: Markdown handles it.
            i += 2;
            continue;
        }
        if (char === "`") {
            // A code span runs to the next run of exactly as many backticks.
            let run = 1;
            while (text[i + run] === "`") run++;
            const ticks = "`".repeat(run);
            let end = text.indexOf(ticks, i + run);
            while (end !== -1 && text[end + run] === "`") {
                let next = end;
                while (text[next] === "`") next++;
                end = text.indexOf(ticks, next);
            }
            i = end === -1 ? i + run : end + run;
            continue;
        }
        if (char === "$" && text[i + 1] === "$") {
            const end = text.indexOf("$$", i + 2);
            if (end !== -1 && text.slice(i + 2, end).trim() !== "") {
                found.push({ from: base + i, to: base + end + 2, tex: text.slice(i + 2, end).trim(), display: true });
                i = end + 2;
                continue;
            }
        }
        if (char === "$") {
            const end = closingDollar(text, i + 1);
            if (end !== -1) {
                found.push({ from: base + i, to: base + end + 1, tex: text.slice(i + 1, end), display: false });
                i = end + 1;
                continue;
            }
        }
        i++;
    }
}

/**
 * Where inline math that opens at `start` closes, or -1. Pandoc's rule, so prices stay
 * prices: no space just inside either dollar, no digit right after the closing one, and
 * no blank line in between.
 */
function closingDollar(text: string, start: number): number {
    if (start >= text.length || /\s/.test(text[start]!)) {
        return -1;
    }
    for (let i = start; i < text.length; i++) {
        const char = text[i]!;
        if (char === "\\") {
            i++;
            continue;
        }
        if (char === "\n" && text[i + 1] === "\n") {
            return -1;
        }
        if (char === "$") {
            if (/\s/.test(text[i - 1]!) || /[0-9]/.test(text[i + 1] ?? "")) {
                return -1;
            }
            return i;
        }
    }
    return -1;
}

/** `source` with each piece of math replaced by `token(n)`, and the pieces in order. */
export function extractMath(source: string, token: (n: number) => string): { text: string; math: MathRange[] } {
    const math = findMath(source);
    let text = "";
    let at = 0;
    math.forEach((piece, n) => {
        text += source.slice(at, piece.from) + token(n);
        at = piece.to;
    });
    return { text: text + source.slice(at), math };
}
