// The generic block syntax every Markdown extension uses, so a new construct is a new name,
// not a parser change. Shared by the server's renderer and the editor (plain TypeScript).
//
//   :::name args          A container: its lines are Markdown, rendered inside the construct.
//   ...                   More colons nest without ambiguity (`::::columns` holding
//   :::                   `:::column` blocks); the same count nests too, counted in pairs.
//
//   > [!type]± Title      A callout, as in Obsidian: a blockquote whose first line names a
//   > ...                 type. `-` makes it folded, `+` foldable and open.
//
//   ```name args          A named fence: raw content for a construct that is not Markdown
//   ...                   (queries). Only names the caller lists; other fences stay code.
//   ```
//
// Blocks are found at the top level only (indented at most 3 spaces, not inside code). A
// container's content is parsed again by whoever renders it, which finds the nested ones.

export type BlockKind = "container" | "callout" | "fence";

export interface Block {
    kind: BlockKind;
    /** Lowercased: the construct's name, or a callout's type. */
    name: string;
    /** The rest of the first line: arguments, or a callout's title. */
    args: string;
    /** The lines inside: a container's as written, a callout's without their `>`, a fence's raw. */
    content: string;
    /** Where the content starts in the source: containers and fences (a callout's lines lose their `>`). */
    contentFrom: number;
    /** A callout's fold marker: "-" folded, "+" foldable and open, "" not foldable. */
    fold: "" | "+" | "-";
    /** The block's first character in the source. */
    from: number;
    /** Just after its last line (before that line's newline). */
    to: number;
    /** Its first and last line, counted from 0. */
    startLine: number;
    endLine: number;
}

const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CONTAINER_OPEN = /^ {0,3}(:{3,})\s*([A-Za-z][\w-]*)\s*(.*?)\s*$/;
const CONTAINER_CLOSE = /^ {0,3}(:{3,})\s*$/;
const CALLOUT = /^ {0,3}>\s?\[!([A-Za-z][\w-]*)\]([+-]?)\s*(.*?)\s*$/;
const QUOTE_LINE = /^ {0,3}>/;
const QUOTE_PREFIX = /^ {0,3}> ?/;

/** Whether `line` closes the code fence opened by `fence`. */
function closesFence(line: string, fence: string): boolean {
    const match = line.match(CODE_FENCE);
    return !!match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && match[2]!.trim() === "";
}

/** The top-level blocks in `source`, in order. `fenceNames`: the fences that are constructs. */
export function findBlocks(source: string, fenceNames: ReadonlySet<string>): Block[] {
    const lines = source.split("\n");
    const starts: number[] = [];
    let offset = 0;
    for (const line of lines) {
        starts.push(offset);
        offset += line.length + 1;
    }
    const lineEnd = (n: number) => starts[n]! + lines[n]!.length;
    const blocks: Block[] = [];

    let i = 0;
    while (i < lines.length) {
        const line = lines[i]!;

        const fence = line.match(CODE_FENCE);
        if (fence) {
            const [name = "", ...rest] = fence[2]!.trim().split(/\s+/);
            let end = i + 1;
            while (end < lines.length && !closesFence(lines[end]!, fence[1]!)) end++;
            const last = Math.min(end, lines.length - 1);
            if (fenceNames.has(name.toLowerCase())) {
                const contentTo = end < lines.length ? starts[end]! - 1 : source.length;
                blocks.push({
                    kind: "fence",
                    name: name.toLowerCase(),
                    args: rest.join(" "),
                    content:
                        i + 1 < lines.length ? source.slice(starts[i + 1]!, Math.max(starts[i + 1]!, contentTo)) : "",
                    contentFrom: i + 1 < lines.length ? starts[i + 1]! : source.length,
                    fold: "",
                    from: starts[i]!,
                    to: lineEnd(last),
                    startLine: i,
                    endLine: last,
                });
            }
            i = end + 1;
            continue;
        }

        const open = line.match(CONTAINER_OPEN);
        if (open) {
            const colons = open[1]!.length;
            let depth = 1;
            let end = i + 1;
            let inCode: string | null = null;
            for (; end < lines.length; end++) {
                const next = lines[end]!;
                if (inCode !== null) {
                    if (closesFence(next, inCode)) inCode = null;
                    continue;
                }
                const code = next.match(CODE_FENCE);
                if (code) {
                    inCode = code[1]!;
                    continue;
                }
                const nested = next.match(CONTAINER_OPEN);
                if (nested && nested[1]!.length === colons) depth++;
                const close = next.match(CONTAINER_CLOSE);
                if (close && close[1]!.length === colons && --depth === 0) break;
            }
            // Unclosed: it runs to the end, so a block being typed still renders.
            const closed = end < lines.length;
            const contentFrom = i + 1 < lines.length ? starts[i + 1]! : source.length;
            const contentTo = closed ? Math.max(contentFrom, starts[end]! - 1) : source.length;
            const last = closed ? end : lines.length - 1;
            blocks.push({
                kind: "container",
                name: open[2]!.toLowerCase(),
                args: open[3]!,
                content: source.slice(contentFrom, Math.max(contentFrom, contentTo)),
                contentFrom,
                fold: "",
                from: starts[i]!,
                to: lineEnd(last),
                startLine: i,
                endLine: last,
            });
            i = last + 1;
            continue;
        }

        const callout = line.match(CALLOUT);
        if (callout) {
            let end = i + 1;
            while (end < lines.length && QUOTE_LINE.test(lines[end]!)) end++;
            const body = lines.slice(i + 1, end).map((l) => l.replace(QUOTE_PREFIX, ""));
            blocks.push({
                kind: "callout",
                name: callout[1]!.toLowerCase(),
                args: callout[3]!,
                content: body.join("\n"),
                contentFrom: i + 1 < lines.length ? starts[i + 1]! : source.length,
                fold: callout[2] as "" | "+" | "-",
                from: starts[i]!,
                to: lineEnd(end - 1),
                startLine: i,
                endLine: end - 1,
            });
            i = end;
            continue;
        }

        i++;
    }
    return blocks;
}
