:::infobox Kitchen sink
**What:** every construct a note can show
**Where:** inside [[Start here]]
:::

Every kind of block a note can show, to copy from. Open the editor to see the Markdown behind each one.

## Text

Paragraphs with **bold**, _italic_, `code`, ~~struck~~ text, [a link](https://numsgil.co) and a bare address:
https://numsgil.co.

> A quotation.

1. A numbered list
2. with two items

- [x] A task done
- [ ] A task to do

| Column | Another |
| ------ | ------- |
| Cell   | Cell    |

---

## Math

Inline, $a^2 + b^2 = c^2$, and on its own line:

$$\nabla \cdot \mathbf{E} = \frac{\rho}{\varepsilon_0}$$

## Code

```ts
function greet(name: string): string {
    return `Hello, ${name}`;
}
```

## Callouts

> [!note]
> A note.

> [!tip] With a title of its own
> A tip.

> [!warning]- Folded
> Opens when clicked.

> [!danger]
> Danger.

## Layout

::::columns
:::column
The left column.
:::
:::column
The right column. Columns stack on narrow screens.
:::
::::

::::tabs
:::tab First
One panel at a time.
:::
:::tab Second
The other panel.
:::
::::

:::aside A margin note
Quieter than a callout.
:::

## Queries

A query lists notes of this space, picked and ordered as it says; it never lists the note it is in. Notes tagged
`starter`, with their Status property:

```query
table Status
from #starter
sort file.title
```

What a table shows can be computed: arithmetic, and functions like `upper`, `length`, `round` and `choice`.

```query
table Reading as Minutes, Reading * 60 as Seconds, upper(Status), length(file.title) as Letters,
    choice(Reading > 5, "long", "short") as Read
from #starter
```

A property naming a note leads to it: [[Start here]]'s `Next` is this note, so `Next.Status` is this note's Status.

```query
table Next, Next.Status as "Its status"
where Next
```

`this` is the note the query is in. This note's `MinReading` property is 2, so this lists the notes that take at
least that long to read. Change the property, and the query follows.

```query
list Reading
where Reading >= this.MinReading
```

A query can draw its notes too: `bars` gives each one a bar as long as its value, `kanban` puts them in columns by
their first value.

```query
bars Reading
from #starter
```

```query
kanban Status, Reading
from #starter
```

## Values and functions

A `vars` block names values and functions, computed in the note, one per line. A value reads like a property, in
this note's queries and from other notes (`[[Kitchen sink]].Seconds`); a function runs here with what it is given,
and other notes call it as `[[Kitchen sink]].perMinute(...)`.

```vars
// The guide's reading time, in seconds.
Seconds = [[Start here]].Reading * 60
perMinute(words) = words / [[Start here]].Reading
Pace = perMinute(600)
```

Code that starts with `=` shows a value in the text: the guide takes `= Seconds` seconds to read, at `= Pace` words
a minute.

## Meters and plots

A `meter` block draws a value between a min and a max, one setting per line: past `warn` it turns gold, past
`danger` red. A blank line starts another meter.

```meter
label: Reading the guide
value: [[Start here]].Reading
max: 10
warn: 5
danger: 8
unit: minutes
```

A `plot` block draws an expression in `x`, from `from` to `to`. Hover the line for its values, or open the table
under it.

```plot
title: Pace, by length
y: perMinute(x)
from: 0
to: 900
xLabel: Words
yLabel: Words a minute
```

## Pathfinder rules

A link to an entry of the rules shows its name: [[spell:fireball]], [[feat:Power Attack|a label]]. An embed alone
on its line shows the whole entry:

![[spell:Magic Missile]]
