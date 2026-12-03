// A line diff, for comparing a note's versions and a save conflict's two sides. The common
// start and end are set aside first, then the middle is compared with a longest common
// subsequence; a middle too big for that (millions of line pairs) shows as all removed then
// all added. Plain TypeScript, shared.

export interface DiffLine {
    kind: "same" | "added" | "removed";
    text: string;
}

const MAX_CELLS = 4_000_000;

/** How `before` became `after`, line by line. */
export function diffLines(before: string, after: string): DiffLine[] {
    const a = before.split("\n");
    const b = after.split("\n");
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const same = (text: string): DiffLine => ({ kind: "same", text });
    const middle = middleDiff(a.slice(start, endA), b.slice(start, endB));
    return [...a.slice(0, start).map(same), ...middle, ...a.slice(endA).map(same)];
}

function middleDiff(a: string[], b: string[]): DiffLine[] {
    const removed = (text: string): DiffLine => ({ kind: "removed", text });
    const added = (text: string): DiffLine => ({ kind: "added", text });
    if (a.length === 0 || b.length === 0 || a.length * b.length > MAX_CELLS) {
        return [...a.map(removed), ...b.map(added)];
    }
    // lcs[i * width + j]: the longest common subsequence of a[i..] and b[j..].
    const width = b.length + 1;
    const lcs = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lcs[i * width + j] =
                a[i] === b[j]
                    ? lcs[(i + 1) * width + j + 1]! + 1
                    : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
        }
    }
    const out: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            out.push({ kind: "same", text: a[i]! });
            i++;
            j++;
        } else if (lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!) {
            out.push(removed(a[i++]!));
        } else {
            out.push(added(b[j++]!));
        }
    }
    return [...out, ...a.slice(i).map(removed), ...b.slice(j).map(added)];
}

/** How many lines a diff adds and removes. */
export function diffSize(lines: DiffLine[]): { added: number; removed: number } {
    return {
        added: lines.filter((line) => line.kind === "added").length,
        removed: lines.filter((line) => line.kind === "removed").length,
    };
}
