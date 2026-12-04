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

Notes tagged `starter`, with their Status property:

```query
table Status
from #starter
sort file.title
```
