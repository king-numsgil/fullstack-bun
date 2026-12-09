A space is a set of Markdown notes that link to each other. This note shows how they work; delete it whenever you
like. Everything a note can show is in [[Kitchen sink]], a child of this one.

## Notes

- **Write** with the Edit button. The editor's **Insert** menu adds callouts, columns, tabs, boxes, queries, math
  and tables; **Attach** (or a paste, or a drop) uploads images and files. Ctrl+S saves and keeps you writing;
  Save saves and closes.
- **Link** to another note with its title in double brackets: `[[Kitchen sink]]`. `[[Kitchen sink|a label]]` shows
  other text, `[[Kitchen sink#Math]]` goes to a heading. A link to a note that does not exist yet, like
  [[A note to write later]], creates it when followed. Renaming a note updates the links to it.
- **Link to the Pathfinder rules** the same way, with the kind first: `[[spell:Fireball]]`, `[[feat:Power Attack]]`.
  `![[spell:Fireball]]` alone on its line shows the whole entry in the note.
- **Arrange** notes as children of others with the **Parent** field: this space's sidebar shows them as a tree.
- **Tag** them, and give them **properties** (a name and a value, like `Status: draft`; a name is letters and
  digits, like `hitPoints`). Queries use both, and can compute with properties (`round(Gold / Weight, 1)`), read
  them from linked notes (`Owner.Faction`) and from their own note (`this.Budget`). A tag on a note's page lists its
  other notes in the sidebar.
- **Compute** in a `vars` block: values (`Speed = Level * 5`), read like properties everywhere, and functions
  (`drag(v) = 0.5 * pow(v, 2)`), called from other notes as `[[Physics]].drag(10)`. Code starting with `=` shows a
  value in the text.
- **Draw** with a `meter` block (a value between a min and a max) or a `plot` block (an expression in `x`, as a
  line), and with queries: `bars` and `kanban`.
- **Try values** with a `controls` block: sliders, knobs, switches and choices that set the note's own properties.
  Everything computed from them on the page follows as they move; editors save them from the bar over the note.

## Who sees what

Each note says who may read it: **private** (you), **members** (everyone in the space) or **shared** (members you
pick). Members are owners, editors (who write) and readers (who only read). Add them from the space's settings.

## History and the trash

Every save is kept: a note's **History** (in its ⋯ menu) shows and restores its past versions. A deleted note waits 30 days in the
space's **Trash**.

## Math

Between dollar signs, in LaTeX: $e^{i\pi} + 1 = 0$ in a line, or on its own:

$$\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}$$
