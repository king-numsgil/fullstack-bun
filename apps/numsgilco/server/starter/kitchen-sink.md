:::infobox Kitchen sink
**What:** every construct a note can show
**Where:** inside [[Start here]]
**Try:** the controls, under Controls: everything computed from them follows
:::

Every kind of block a note can show, to copy from. Open the editor to see the Markdown behind each one. Its
children, [[Ash]], [[Bram]], [[Corin]] and [[Dela]], are members of an imaginary expedition: notes with properties
for the queries below to find, sort and compute with.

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

A query lists notes of this space, picked and ordered as it says; it never lists the note it is in. The expedition,
tagged `example`, highest level first:

```query
table Role, Level, Status
from #example
sort Level desc
```

Cards show each note's portrait when it has one, its values and its tags. A column is labelled with what it says,
unless `as` names it:

```query
cards Role, Level, Gold * 2 as "Gold after the heist"
from #example
```

What a query shows can be computed: arithmetic (`+` joins text when one side is not a number), and functions like
`round`, `choice`, `upper` and `length`. Here, sorted by how hurt each member is:

```query
table HP + " / " + MaxHP as Health, round(HP / MaxHP * 100) as "Health %",
    choice(HP / MaxHP < 0.5, "hurt", "fine") as State, upper(Role) as Shout, length(file.title) as Letters
from #example
sort HP / MaxHP
```

`where` keeps the notes its condition holds for: comparisons, `and`, `or`, `not`, `contains`, and `like` with `%`
for any text:

```query
list Role, Status
from #example
where Level >= 4 and (Status = "ready" or Role like "W%")
```

A property naming a note leads to it: [[Dela]]'s `Mentor` is Bram, so `Mentor.Role` is Bram's role.

```query
table Mentor, Mentor.Role as "Mentor's role", Mentor.Level - Level as "Levels ahead"
from #example
where Mentor
```

Values computed in other notes read like properties: each member's `vars` block computes `Carry` and `Load` with
this note's functions (below).

```query
table Strength, Carry as "Carries (kg)", Pack as "Pack (kg)", Load + "%" as Load
from #example
sort Load desc
```

`this` is the note the query is in: this note's `MinLevel` property, which a control below sets, picks the members
at or above that level.

```query
list Level
from #example
where Level >= this.MinLevel
sort Level desc
```

A query can draw its notes too: `bars` gives each one a bar as long as its value, `kanban` puts them in columns by
their first value, each a card with the others.

```query
bars Gold
from #example
sort Gold desc
```

```query
kanban Status, Role, "Level " + Level
from #example
```

## Values and functions

A `vars` block names values and functions, one per line, computed in the note. A value reads like a property, in
this note's queries and from other notes (`[[Kitchen sink]].Shot`). A function runs with what it is given and this
note's values, so any note can be a library: the members call `[[Kitchen sink]].carry(Strength)`. The block is code
and shows nothing on the page (open the editor to read it), unless a value in it fails: its values show where
something asks for them, as in the text below.

```vars
// Functions, for this note and any other.
carry(strength) = strength * 3
modifier(score) = floor((score - 10) / 2)
greet(name) = "Hail, " + name + "!"
// A projectile's range (metres) and time in the air (seconds), at a speed in m/s and an angle in degrees.
range(speed, angle) = pow(speed, 2) * sin(2 * angle * pi() / 180) / Gravity
flight(speed, angle) = 2 * speed * sin(angle * pi() / 180) / Gravity
// Values, from this note's properties (the controls below set them) and each other.
Gravity = 9.81
Shot = round(range(Speed, Angle), 1)
Airtime = round(flight(Speed, Angle), 2)
Best = round(range(Speed, 45), 1)
Daily = choice(Pace = "forced", 32, choice(Pace = "slow", 16, 24))
Light = choice(Lit, "the lantern is lit", "the lantern is dark")
```

Code that starts with `=` shows a value in the text:

- A shot at `= Speed` m/s and `= Angle`° lands `= Shot` m away after `= Airtime` s; at 45° it would reach
  `= Best` m.
- At a `= Pace` pace the expedition covers `= Daily` km a day, and `= Light`.
- Bram carries up to `= [[Bram]].Carry` kg, as his note computes it; calling the function with Ash's strength gives
  `= carry([[Ash]].Strength)` kg. A strength of 16 gives a modifier of `= modifier(16)`, and Corin's is
  `= [[Corin]].Modifier`.
- `= greet("Dela")` This note's tags: `= join(file.tags, ", ")`.

## Controls

A `controls` block sets this note's properties, one control per group of lines: a `slider` or a `knob` (with `min`
and `max`), a `number`, a `toggle` or a `select` (with `options`). Move one and everything computed from it on this
page follows: the values above, the meters and plots below, the query of members by level. Anyone who can read the
note can try values; its editors can save them with the bar that appears over the note.

```controls
property: Speed
kind: slider
min: 5
max: 60
unit: m/s

property: Angle
kind: knob
min: 0
max: 90
step: 5
unit: °

property: MinLevel
kind: number
label: Minimum level
min: 1
max: 10

property: Lit
kind: toggle
label: Lantern

property: Pace
kind: select
options: slow, steady, forced
```

## Meters and plots

A `meter` block draws a value between a min and a max, one setting per line: past `warn` it turns gold, past
`danger` red. When `danger` is below `warn`, low values are the bad ones. A blank line starts another meter.

```meter
label: The shot, against a 250 m target
value: Shot
max: 250
unit: m

label: Corin's health
value: [[Corin]].HP
max: [[Corin]].MaxHP
warn: [[Corin]].MaxHP / 2
danger: [[Corin]].MaxHP / 4

label: Dela's pack
value: [[Dela]].Load
max: 100
warn: 75
danger: 90
unit: %
```

A `plot` block draws an expression in `x`, from `from` to `to`. Hover the line for its values, or open the table
under it. This one is the range at the slider's speed, by angle:

```plot
title: Range by angle
y: range(Speed, x)
from: 0
to: 90
xLabel: Angle (°)
yLabel: Range (m)
```

`samples` says how many points to draw: with one per score, a step function shows its steps.

```plot
title: Modifier by score
y: modifier(x)
from: 1
to: 20
samples: 20
xLabel: Score
yLabel: Modifier
```

## Drawings

An `svg` block shows the drawing its source describes. A number after `svg` is its width in pixels; without one, the
drawing's own size decides. It is never wider than the note. The page's colors do not reach inside it (`currentColor`
is black), but its own style can follow the theme, as this one's lines and names do:

```svg 320
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120">
    <title>The road from the camp to the vault</title>
    <style>
        .road { stroke: #d5d8de; }
        .name { fill: #d5d8de; }
        @media (prefers-color-scheme: light) {
            .road { stroke: #3a3f48; }
            .name { fill: #3a3f48; }
        }
    </style>
    <path class="road" d="M40 80 C 110 10, 200 130, 280 50" fill="none" stroke-width="3" stroke-dasharray="8 6"/>
    <circle cx="40" cy="80" r="9" fill="#3f9c6b"/>
    <rect x="271" y="41" width="18" height="18" fill="#c8772e"/>
    <g class="name" font-family="sans-serif" font-size="13" text-anchor="middle">
        <text x="40" y="108">Camp</text>
        <text x="280" y="82">Vault</text>
    </g>
</svg>
```

## Pathfinder rules

A link to an entry of the rules shows its name: [[spell:fireball]], [[feat:Power Attack|a label]]. An embed alone
on its line shows the whole entry:

![[spell:Magic Missile]]
