# Queries

A ` ```query ` block in a note lists other notes of the same space, picked and ordered by what you write: a
subset of Obsidian Dataview's query language (DQL), so simple Dataview queries work as written.

> **Keep this file up to date.** Any change to the language (`app/markdown/query.ts`), to how queries select and
> compare (`app/markdown/compute/evaluate.ts`) or to what they show (`app/markdown/compute/outputs.ts`) updates this reference in
> the same commit.

````markdown
```query
table Class, Level, hitPoints as HP, round(Gold / Weight, 1) as "Gold/kg", Owner.Faction
from #character and [[Party]]
where Level >= this.MinLevel and Status != "dead"
sort Level desc, file.title
limit 20
```
````

## At a glance

| Part                                              | Says                                 | Default           |
| ------------------------------------------------- | ------------------------------------ | ----------------- |
| `list`/`table`/`cards`/`bars`/`kanban` and values | how the notes show, and what of them | `list`, no values |
| `from`                                            | where the notes come from            | the whole space   |
| `where`                                           | which of them                        | all of them       |
| `sort`                                            | in what order                        | by title          |
| `limit`                                           | how many                             | all of them       |

What a table shows, what `where` tests and what `sort` orders by are all
[expressions](#expressions): fields, values, arithmetic, functions, and fields of other notes.

The output, if any, comes first. The clauses come after it, in any order. `where` can be repeated (each one applies);
`from`, `sort` and `limit` once each. Keywords ignore case (`TABLE`, `Where`). Line breaks and spaces are free.

## What a query sees

- The notes of the space the note is in, **only those the reader may read**: the same query shows a reader fewer
  notes than its owner. A note under a hidden note is still found by its tag; `from [[...]]` cannot reach it
  through the hidden one (see below).
- **Never the note the query is in.**
- Results stay live: when a note changes, pages showing the query update.
- Queries work in notes, in a space's description (its front page) and in the editor's Preview.

## Output

```
list                     each note as a link (the default when the query starts with a clause)
list Class, Level        each note, then its values: "Aldric  Fighter · 9"
table Class, Level       a table: the note first, then a column per value
cards Class, Level       cards: the portrait (when the note has one), the title, the values, the tags
bars Gold / Weight       a bar per note, as long as its value against the largest, the value at its tip
kanban Status, Level     columns by the first value, each note a card with its other values
```

- **`bars`** takes exactly one value. A value that is no number (text, nothing) or not above 0 gets no bar; it
  still shows at the tip (a dash when there is none). The order is the query's: `sort Gold desc` ranks them.
- **`kanban`** takes the value to group by, then any values to show on the cards. Columns are in the language's
  order (numbers as numbers, then text), notes without a value in a last column, "None"; cards keep the query's
  order within each column. The board scrolls sideways when its columns outgrow the note.

- Values are separated by commas, and each is any [expression](#expressions): `Level * 2`,
  `round(Gold / Weight, 1)`, `Owner.Faction`. One a note does not have is left out (`list`, `cards`) or empty
  (`table`).
- `as` names a column or a card's line: `Level as Lvl`, `hitPoints as "Hit points"`. Without it, the label is the
  expression as written: `Level * 2`.
- A field named like a keyword is written in double quotes: `"limit"`. A quoted text alone is a field's name here
  and in `sort`; anywhere else (`"L" + Level`, in `where`) it is text.
- `file.createdAt` and `file.updatedAt` show as days (`2026-12-03`); lists as their items, separated by commas.

## Fields

A field is one of the note's properties, by name, or what the app knows of the note, under `file.`.

**A name without `file.` is always a property.** An NPC's `Title: Duke` is `Title`; the note's own title is
`file.title`. Likewise `tags`, `parent` or `owner` are properties named so, not the note's.

**A property's name is letters and digits, starting with a letter**: `status`, `hitPoints`, `HP2`. Saving a note
refuses any other (`Hit points`, `hit-points`, `hit_points`), so a name is always one word in a query, and
`Gold-Weight` is Gold minus Weight.

**Names ignore case**: `hitPoints`, `HitPoints` and `hitpoints` are the same property. For `file.` names, `_` is
ignored too: `file.createdAt` is `file.created_at`.

**A property written more than once is a list** (`Ally: [[Aldric]]` and `Ally: Bryn`): it shows as `[[Aldric]], Bryn`,
`= "Bryn"` and `contains` ask whether one of its items matches, and `length(Ally)` is 2.

What the app knows (Dataview's names work too):

| Field            | Dataview     | Is                                               |
| ---------------- | ------------ | ------------------------------------------------ |
| `file.title`     | `file.name`  | the note's title                                 |
| `file.tags`      |              | its tags (a list), without `#`                   |
| `file.createdAt` | `file.ctime` | when it was created (date and time)              |
| `file.updatedAt` | `file.mtime` | when it was last saved (date and time)           |
|                  | `file.cday`  | the day it was created                           |
|                  | `file.mday`  | the day it was last saved                        |
| `file.parent`    |              | the title of the note it is inside, if any       |
| `file.owner`     |              | the username of who created it (if still a user) |

Any other `file.` name is a mistake, shown in place of the results (`file.titel`: `No field "file.titel": file. has
file.title, ...`). Property names are never checked: a property no note has just matches nothing.

## from

Where the notes come from.

```
from #character              notes tagged character, sub-tags included (#character/npc)
from [[Aerth]]               notes inside Aerth in the tree, at any depth (not Aerth itself)
from #npc and [[Aerth]]      both
from #npc or #villain        either
from #npc and -[[Graveyard]] not: - , ! or not
from (#npc or #villain) and [[Aerth]]
```

- **Tags** ignore case and include sub-tags: `#place` finds `#place/city` and `#place/city/tavern`.
- **`[[Note]]` means the tree**: the notes inside that note, its children and theirs. This is where we differ from
  Dataview, whose `[[Note]]` means the notes linking to it (not available yet). The title ignores case; a
  `[[Note|label]]` or `[[Note#Section]]` counts as `[[Note]]`. If a note in between is one the reader cannot see,
  the notes below it are not "inside" for that reader.
- There are no folders, so no `from "folder"`: `[[Note]]` is our folder.

## where

Which notes are kept: those for which the condition holds.

```
where Level >= 3
where Status = "dead"
where Class != "wizard"
where file.title like "Aerth%"
where Class contains "iz"
where file.tags contains #npc
where file.owner = "numsgil"
where Status                         has the property, not empty
where not Status                     has no Status (or an empty one)
where (Class = "wizard" or Class = "sorcerer") and Level > 5
where Gold / Weight > 20             any expression
where Level >= this.MinLevel         the note the query is in
where Owner.Faction = "Mud Tooth"    a field of the note Owner names
```

### Values

- Text in double quotes: `"dead"`, `"He said \"no\""` (a backslash keeps the next character). No single quotes.
- Numbers: `3`, `-2`, `9.81`.
- `true` and `false`: `where Cursed = true` finds `Cursed: true` (and `True`). On its own, a property whose text is
  `false` (any case) counts as false, as a toggle writes it: `where not Lit` finds `Lit: false`.
- Dates are text: `"2026-12-03"`, in quotes. Unquoted, a date is a mistake (it would read as 2026 minus 12 minus 3).
- Tags and links stand for their name: `#npc` is `"npc"`, `[[Aerth]]` is `"Aerth"`.
- A bare word is a field: `Level`, `hitPoints`, `file.title`, `Owner.Faction`, `this.MinLevel`. Two fields can be
  compared: `where Level > MaxLevel`.

### Comparisons

| Operator          | Holds when                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `=` (also `==`)   | the values are equal                                                                      |
| `!=`              | they are not equal, **or the note does not have the field**                               |
| `<` `<=` `>` `>=` | they are in that order, both of one kind (see below)                                      |
| `contains`        | the text holds the other one, anywhere                                                    |
| `like`            | the whole text matches the pattern: `%` any run of characters (none too), `_` exactly one |

**Text ignores case everywhere**: `Status = "Dead"` finds "dead". Spaces at either end are ignored. Accents count
(`"Éa"` is not `"Ea"`).

**Properties are text, compared by what they look like:**

- Both look like numbers: compared as numbers (`9 < 10`, `8 = 8.0`).
- Both look like dates (`2026-12-03`, optionally with a time, `2026-12-03T14:30:00Z`): compared as dates.
- Otherwise as text, alphabetically.
- `<`, `<=`, `>`, `>=` only compare values of the same kind: `Level > 8` is false for a note whose Level is "high",
  never true by alphabetical accident. `=` and `!=` compare anything.

**A field the note does not have** makes every comparison false, except `!=`, which is true: `Status != "dead"`
keeps the notes with no Status.

**`like`** matches the whole value: `"Aerth%"` begins with Aerth, `"%Aerth"` ends with it, `"%aerth%"` holds it
anywhere (like `contains`), `"Br_n"` is Bryn or Bran. Any other character is itself (`.` and `*` mean nothing
special). There is no escape for a literal `%` or `_`.

**On tags** (a list):

- `file.tags = #npc` and `file.tags contains #npc`: the note has that exact tag (sub-tags do not count here, unlike
  `from`).
- `file.tags like "place/%"`: one of its tags matches.
- `<` and `>` are always false.

### Combining

`not` (or `!`) binds tighter than `and`, which binds tighter than `or`; parentheses group. So
`a or b and c` is `a or (b and c)`, and `not a and b` is `(not a) and b`. Comparisons and arithmetic bind tighter
still: `not Level > 3 * 2` is `not (Level > (3 * 2))`.

Several `where` clauses all apply, each one grouped whole:

```
where Class = "wizard" or Class = "sorcerer"
where Level > 5
```

is `(Class = "wizard" or Class = "sorcerer") and Level > 5`.

A field alone is true when the note has it, not empty (a list: not empty). A number alone is true unless it is 0.

## Expressions

Wherever a value goes (what `list`, `table` and `cards` show, `where`, `sort`), you can compute one.

### Arithmetic

```
table Level * 2, Gold / Weight, Level - 1, Level % 2, -Level, "Level " + Level
```

- `+` `-` `*` `/` `%` (the remainder), and `-` before a value. `*`, `/` and `%` before `+` and `-`; parentheses
  group: `(1 + 2) * 3` is 9.
- Properties are text, and text that looks like a number counts as that number: `Level: 9` gives `Level * 2` = 18.
- `+` adds two numbers; otherwise it joins them as text: `"Level " + Level` is `Level 9`.
- **Nothing in, nothing out**: a missing field, text that is no number (`Class * 2`), or dividing by 0 gives an empty
  cell, never a mistake. In `where`, a comparison with it is false (as with any missing field).
- Numbers show without float noise: `0.1 + 0.2` is `0.3`.
- `-` between two words is always a subtraction, with or without spaces: `Gold-Weight` is `Gold - Weight`
  (property names never hold a `-`).

### Functions

```
table round(Gold / Weight, 1), upper(Class), default(Status, "alive"), choice(Level > 5, "veteran", "green")
where startswith(file.title, "Sir") and length(file.tags) > 1
```

Names ignore case. Calling one with the wrong number of arguments is a mistake. A function given what it cannot use
(text where a number goes, a missing field) gives nothing, and so does one with no real answer: `sqrt(-1)`, `ln(0)`,
`asin(2)`. Angles are in radians: degrees are `Angle * pi() / 180`.

| Function                      | Gives                                                             |
| ----------------------------- | ----------------------------------------------------------------- |
| `round(x)`, `round(x, n)`     | `x` rounded, to `n` places after the point                        |
| `trunc(x)`                    | its whole part: `trunc(-2.7)` is -2                               |
| `floor(x)`, `ceil(x)`         | rounded down, rounded up                                          |
| `abs(x)`                      | without its sign                                                  |
| `min(a, b, ...)`              | the smallest number; lists count item by item: `min(Ally.Level)`  |
| `max(a, b, ...)`              | the largest number, likewise                                      |
| `sum(a, b, ...)`              | the numbers added up, likewise (0 when there are none)            |
| `average(a, b, ...)`          | their mean, likewise                                              |
| `number(x)`                   | the first number in a text: `number("18 years")` is 18            |
| `sqrt(x)`                     | the square root                                                   |
| `pow(x, y)`                   | `x` to the power `y`: `pow(2, 10)` is 1024                        |
| `exp(x)`                      | e to the power `x`                                                |
| `ln(x)`, `log10(x)`           | the natural logarithm, the base-10 logarithm                      |
| `log(x)`, `log(x, base)`      | the natural logarithm, or in `base`: `log(8, 2)` is 3             |
| `sin(x)`, `cos(x)`, `tan(x)`  | of an angle in radians                                            |
| `asin(x)`, `acos(x)`          | the angle, in radians, whose sine or cosine is `x`                |
| `atan(x)`, `atan2(y, x)`      | the angle whose tangent is `x`; the angle of the point (`x`, `y`) |
| `pi()`                        | π, 3.14159...                                                     |
| `length(x)`                   | how many items in a list, characters in a text; 0 when missing    |
| `lower(x)`, `upper(x)`        | in lowercase, in uppercase                                        |
| `contains(x, part)`           | whether the text holds `part` (ignoring case), the list the item  |
| `startswith(x, prefix)`       | whether the text begins with `prefix`, ignoring case              |
| `endswith(x, suffix)`         | whether it ends with `suffix`, ignoring case                      |
| `replace(x, old, new)`        | every `old` replaced by `new`, as written (case counts)           |
| `join(list)`, `join(list, s)` | the items as one text, separated by `", "` or by `s`              |
| `string(x)`                   | as text, as a table shows it                                      |
| `choice(c, yes, no)`          | `yes` when `c` holds, else `no`                                   |
| `default(x, fallback)`        | `fallback` when `x` is missing or empty, else `x`                 |

### Fields of other notes

A property naming a note leads to it: with `Owner: [[Snik]]` (or plainly `Owner: Snik`), `Owner.Faction` is Snik's
Faction, and `Owner.file.title` its title.

```
table Owner.Faction, Owner.Rank
where Owner.Alive = true
sort Owner.Rank
```

- The name is a title (ignoring case), as in a link: `[[Snik|the treasurer]]` and `[[Snik#Notes]]` count as
  `Snik`.
- Only notes the reader may read: one they cannot see gives nothing, as a missing note does.
- A list follows each of its items: with two `Ally` lines, `Ally.Level` is both levels, `sum(Ally.Level)` their sum.
- Chains work: `Owner.Ally.Class`.
- A link leads there too, with no property in between: `[[Snik]].Faction`, `[[Snik]].file.title`.

### this

`this` is the note the query is in: `this.MinLevel` is its MinLevel property, `this.file.title` its title.

```
where Level >= this.MinLevel and Price <= this.Budget
```

It is how a query takes a setting without being edited: change the note's property, and its query follows. In the
editor's Preview, `this` is the form as it stands, saved or not (its vars blocks included). In a space's
description, there is no `this`: its fields are missing.

## sort

```
sort Level desc, file.title
sort file.updatedAt descending
sort Gold / Weight desc
sort "limit"
```

- Values separated by commas, each any expression; each `asc` (the default, also `ascending`) or `desc`
  (`descending`).
- Values compare as in `where`: numbers as numbers, dates as dates, text alphabetically ignoring case.
- **Notes without a value go last**, whichever the direction.
- Ties are broken by title, so the order is always the same. Without `sort`, notes are in title order.

## limit

```
limit 10
```

At most that many notes, after sorting. A whole number.

## Mistakes

A query that cannot be read shows its mistake in place of the result, with where it is:
`Line 2, column 11: Expected a #tag or a [[note]], found "nowhere"`. The rest of the note renders as usual.

## Values and functions: vars

A ` ```vars ` block names values and functions of its note, one per line, each written in the same expressions as
queries:

````markdown
```vars
// Anything after // on its own line is a comment.
Encumbrance = Gold / Weight
Speed = choice(Encumbrance > 20, 20, 30)
drag(v, cd) =
    0.5 * 1.225 * pow(v, 2) * cd
```
````

- **A line that starts with a space or a tab continues** the definition above it.
- **A value reads like a property**, everywhere: `Speed` in the note's queries, `Owner.Speed` and
  `[[Snik]].Speed` from other notes, `this.Speed` in its own note's queries, in `where` and `sort` too.
- **It is computed in its own note**: the bare names in it are that note's properties and values, `this` is that
  note. `Owner.Speed` is Snik's Speed as Snik's note computes it.
- **A function** takes what it is given: `drag(10, 0.3)` in its own note (in its vars and its queries),
  `[[Physics]].drag(10, 0.3)` or `Owner.drag(10, 0.3)` from any note. Its body sees its arguments (which hide fields
  of the same name) and its own note, nothing else: a note of formulas is a library.
- **Names** are letters and digits, starting with a letter, and ignore case, like properties'. A name cannot be a
  word of the language (`from`, `and`, `this`, `file`...), a function of the language (`round`) or one of the note's
  properties: a property is what the note stores, a value what it computes.
- **Several blocks** in a note, in callouts and containers too, all count; a name defined twice is a mistake.
- **Saving refuses** a block that cannot be read, a name that is also a property's, and a call to a function of its
  own note that does not exist or takes other arguments. Calls into other notes are only known when they run: a
  wrong one gives nothing.
- **On the page, the block shows nothing**: it is code. Its values show where something asks for them: a value in
  the text (`` `= carry([[Ash]].Strength)` ``, below), a query's column, a meter.

**What cannot be computed gives nothing**, as everywhere in queries. A value in the text that fails shows its code,
marked, with why on hover; in the block's place a box lists each value that failed and why:

- A value that needs itself, through others or not (`a = b + 1`, `b = a + 1`), or a function that calls itself:
  `cycle: a → b → a`. Everything that needs it gives nothing too.
- More than 64 values waiting on each other; more than a million steps for a whole page (its queries, values and
  blocks together): `this takes too long to compute`.
- Text longer than 100,000 characters.

## Values in the text

Code starting with `=` shows a value where it is written, computed in the note (Dataview's inline queries, written
the same way):

```markdown
Snik moves `= Speed` feet a round, and the party holds `= sum([[Party]].Gold)` gold.
```

- Bare names are the note's properties and values; `this` is the note; its functions are called bare.
- A value it cannot compute shows a dash. A mistake shows the code, marked, with the mistake on hover.
- In a space's description there is no note: only links reach values (`= [[Party]].Gold`).
- Inside a fenced code block, it stays code.

## Meters and plots

Two blocks draw values for people, computed in the note like `= values` (bare names are its properties and values,
its functions are called bare, other notes through links). Each takes one setting per line, `name: value`; the
value is the rest of the line, written as is (no quotes needed, even for `[[Note]].Field`). Names ignore case; a
line starting with `//` is a comment. The MCP's `render_note` leaves both out.

### meter

````markdown
```meter
label: Load
value: Gold / Weight
max: [[Snik]].MaxLoad
warn: 0.8 * [[Snik]].MaxLoad
danger: [[Snik]].MaxLoad
unit: kg

label: Health
value: HP
max: MaxHP
warn: MaxHP / 2
danger: MaxHP / 4
```
````

| Setting  | Is                                           | Default              |
| -------- | -------------------------------------------- | -------------------- |
| `value`  | an expression: what the gauge shows          | needed               |
| `max`    | an expression: where the gauge is full       | needed               |
| `min`    | an expression: where it is empty             | 0                    |
| `warn`   | an expression: past it, gold, with "Warning" | none                 |
| `danger` | an expression: past it, red, with "Danger"   | none                 |
| `label`  | text, beside the value                       | the value as written |
| `unit`   | text, after the numbers                      | none                 |

- **A blank line starts another meter** in the same block.
- **Past means up**, unless `danger` is below `warn`: then low values are the bad ones (fuel, health), as in the
  second meter above.
- A value that is no number shows a dash and an empty gauge. A mistake in the block, or one that cannot be computed
  (a cycle, a missing function), says so in place.

### plot

````markdown
```plot
title: Drag on a sphere
y: [[Physics]].drag(x, 0.47)
from: 0
to: 50
xLabel: Speed (m/s)
yLabel: Drag (N)
```
````

| Setting   | Is                                                    | Default |
| --------- | ----------------------------------------------------- | ------- |
| `y`       | an expression in `x`: the line                        | needed  |
| `to`      | an expression: where `x` ends                         | needed  |
| `from`    | an expression: where `x` starts                       | 0       |
| `samples` | a whole number: how many points, from 2 to 500        | 60      |
| `min`     | an expression: the y axis reaches at least down to it | none    |
| `max`     | an expression: the y axis reaches at least up to it   | none    |
| `title`   | text, over the plot                                   | none    |
| `xLabel`  | text, under the x axis                                | none    |
| `yLabel`  | text, beside the title                                | none    |

- **`x`** is a value only `y` sees, read before any field of that name.
- **Where `y` has no value** (`sqrt(x)` below 0, text, a missing field), the line has a gap.
- The axes round to clean numbers. Hover the plot for each point's values; **Values**, under it, opens them as a
  table. The last point's value is written at the end of the line.
- One line per plot.

## Controls

A `controls` block puts inputs on the note's page that set **the note's own properties**: move one, and everything
the page computes follows (its values, queries that read `this`, meters, plots), in the reader's browser. Settings
are written like a meter's: one per line, a blank line between controls.

````markdown
```controls
property: Speed
min: 0
max: MaxSpeed
unit: km/h

property: Angle
kind: knob
min: 0
max: 90
step: 5
unit: °

property: Lit
kind: toggle
label: Lantern

property: Stance
kind: select
options: Guarded, Steady, Reckless
```
````

| Setting    | Is                                                          | Default          |
| ---------- | ----------------------------------------------------------- | ---------------- |
| `property` | the property it sets (letters and digits)                   | needed           |
| `kind`     | `slider`, `knob`, `number`, `toggle` or `select`            | `slider`         |
| `min`      | an expression: the lowest value (sliders and knobs need it) | none             |
| `max`      | an expression: the highest (sliders and knobs need it)      | none             |
| `step`     | an expression: what a value moves by                        | 1                |
| `options`  | text: a select's choices, separated by commas               | needed (selects) |
| `label`    | text, over the control                                      | the property     |
| `unit`     | text, after the value (`km/h`; a sign attaches: `45°`)      | none             |

- **Anyone who can read the note can move its controls**, to try values; nothing is saved. A bar over the note lists
  what changed, with **Reset**. For the note's owner and editors it also has **Save**, which writes those properties
  to this note (a new version in its History) and nothing else.
- The values tried stay while the tab is open, even after leaving the note and coming back; a reload forgets them.
- While a control is dragged, the page recomputes at most every 200 ms, and once more when it is let go.
- A knob turns by dragging up or down, or with the arrow keys, Page Up and Page Down, Home and End.
- A toggle writes `true` or `false`; a property it reads counts as on unless it is empty or `false`.
- A control cannot set one of the note's vars values (`Speed = ...`): it says so in place. Nor do controls work in
  a space's description, which has no properties.
- A computed part that names a note some reader may not see (`[[Secret plans]].Gold`) does not follow the
  controls for that reader: it keeps what the server computed, so the page never carries that note's title.
- The MCP's `render_note` leaves controls out.

## Not supported (yet)

Compared with Dataview: no dates as values (`date(today)`, `dur(...)`, `dateformat(...)`), no regular expressions
(`regextest`, `regexreplace`), no `links([[Note]])` or `file.inlinks` (notes linking to a note), no `flatten`,
`group by`, `without id` or `task` queries, no inline `Field:: value` fields (properties only, and vars), no `-` in
`where` for "not" (write `not`), no single quotes, no lambdas (functions are named, in vars). No scripting: vars
cover what it was for, safely.
