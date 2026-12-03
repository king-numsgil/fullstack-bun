// The editor's Insert menu: Markdown templates for the constructs and a few other blocks.
// Each one goes in on lines of its own. With text selected, it wraps the selection (the
// callout's body, the first column...); without, it starts from placeholder text. The
// part to type over first comes back selected. Plain TypeScript, like the rest of
// app/markdown/: a new construct adds its template here.

/** The text to insert, and what to select in it afterwards (offsets into `text`). */
export interface Insertion {
    text: string;
    select: [number, number];
}

export interface Snippet {
    label: string;
    group: "Callouts" | "Layout" | "Other";
    /** `selected`: the whole lines selected in the editor, or "" when nothing is. */
    insert(selected: string): Insertion;
}

/** Builds a template from pieces; the piece wrapped in `[x]` is what gets selected. */
function template(...pieces: (string | [string])[]): Insertion {
    let text = "";
    let select: [number, number] = [0, 0];
    for (const piece of pieces) {
        if (Array.isArray(piece)) {
            select = [text.length, text.length + piece[0].length];
            text += piece[0];
        } else {
            text += piece;
        }
    }
    return { text, select };
}

const quoted = (text: string) =>
    text
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n");

function callout(label: string, type: string, fold: "" | "-" = ""): Snippet {
    return {
        label,
        group: "Callouts",
        insert: (selected) => template(`> [!${type}]${fold} `, [label], "\n", quoted(selected || "Text")),
    };
}

function columns(count: number): Snippet {
    const names = count === 2 ? ["Left", "Right"] : ["Left", "Middle", "Right"];
    return {
        label: `${count} columns`,
        group: "Layout",
        insert(selected) {
            const cells = names.map((name, n): (string | [string])[] => {
                const first = n === 0;
                const content: string | [string] = first ? (selected === "" ? [name] : selected) : name;
                return [":::column\n", content, "\n:::\n"];
            });
            // With a selection, the second column's placeholder is the one to type over.
            if (selected !== "") cells[1]![1] = [names[1]!];
            return template("::::columns\n", ...cells.flat(), "::::");
        },
    };
}

export const SNIPPETS: readonly Snippet[] = [
    callout("Note", "note"),
    callout("Tip", "tip"),
    callout("Warning", "warning"),
    callout("Danger", "danger"),
    callout("Folded", "note", "-"),
    columns(2),
    columns(3),
    {
        label: "Tabs",
        group: "Layout",
        insert: (selected) =>
            template(
                "::::tabs\n:::tab ",
                ["First"],
                "\n",
                selected || "Content",
                "\n:::\n:::tab Second\nContent\n:::\n::::",
            ),
    },
    {
        label: "Infobox",
        group: "Layout",
        insert: (selected) => template(":::infobox ", ["Title"], "\n", selected || "**Key:** value", "\n:::"),
    },
    {
        label: "Aside",
        group: "Layout",
        insert: (selected) =>
            selected === ""
                ? template(":::aside\n", ["A note in the margin."], "\n:::")
                : template(":::aside ", ["Title"], "\n", selected, "\n:::"),
    },
    {
        label: "Query",
        group: "Other",
        insert: () => template("```query\ntable ", ["Status"], "\nfrom #tag\nsort file.title\n```"),
    },
    {
        label: "Display math",
        group: "Other",
        insert: (selected) => template("$$", [selected.replace(/\n/g, " ") || "E = mc^2"], "$$"),
    },
    {
        label: "Table",
        group: "Other",
        insert: () => template("| ", ["Column"], " | Column |\n| --- | --- |\n| Cell | Cell |"),
    },
];
