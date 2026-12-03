# Queries

A ` ```query ` block in a note lists other notes of the same space, picked and ordered by what you write: a
subset of Obsidian Dataview's query language (DQL), so simple Dataview queries work as written.

> **Keep this file up to date.** Any change to the language (`app/markdown/query.ts`), to how queries select and
> compare (`server/query/evaluate.ts`) or to what they show (`server/query/outputs.ts`) updates this reference in
> the same commit.

````markdown
```query
table Class, Level, "Hit points" as HP
from #character and [[Party]]
where Level >= 3 and Status != "dead"
sort Level desc, file.title
limit 20
```
````

## At a glance

| Part                              | Says                                 | Default           |
| --------------------------------- | ------------------------------------ | ----------------- |
| `list`/`table`/`cards` and fields | how the notes show, and which fields | `list`, no fields |
| `from`                            | where the notes come from            | the whole space   |
| `where`                           | which of them                        | all of them       |
| `sort`                            | in what order                        | by title          |
| `limit`                           | how many                             | all of them       |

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
list Class, Level        each note, then its fields: "Aldric  Fighter · 9"
table Class, Level       a table: the note first, then a column per field
cards Class, Level       cards: the portrait (when the note has one), the title, the fields, the tags
```

- Fields are separated by commas. A field a note does not have is left out (`list`, `cards`) or empty (`table`).
- `as` names a column or a card's line: `Level as Lvl`, `"Hit points" as "HP"`.
- A field name with spaces or a keyword's name is written in double quotes: `"Hit points"`, `"limit"`.
- `file.createdAt` and `file.updatedAt` show as days (`2026-12-03`); tags as a comma-separated list.

## Fields

A field is one of the note's properties, by name, or what the app knows of the note, under `file.`.

**A name without `file.` is always a property.** An NPC's `Title: Duke` is `Title`; the note's own title is
`file.title`. Likewise `tags`, `parent` or `owner` are properties named so, not the note's.

**Names ignore case, spaces, `-` and `_`**: `hit-points`, `Hit_Points`, `hitpoints` and `"Hit points"` are the same
property, and `file.createdAt` is `file.created_at`. That matters in `where`, where a quoted text is a value, not a
field: write `hit-points > 50`, not `"Hit points" > 50`.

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
```

### Values

- Text in double quotes: `"dead"`, `"He said \"no\""` (a backslash keeps the next character). No single quotes.
- Numbers: `3`, `-2`, `9.81`.
- Tags and links stand for their name: `#npc` is `"npc"`, `[[Aerth]]` is `"Aerth"`.
- A bare word is a field: `Level`, `hit-points`, `file.title`. Two fields can be compared: `where Level > MaxLevel`.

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

`not` (or `!`) binds tightest, then `and`, then `or`; parentheses group. So
`a or b and c` is `a or (b and c)`, and `not a and b` is `(not a) and b`.

Several `where` clauses all apply, each one grouped whole:

```
where Class = "wizard" or Class = "sorcerer"
where Level > 5
```

is `(Class = "wizard" or Class = "sorcerer") and Level > 5`.

A field alone is true when the note has it, not empty (a list: not empty).

## sort

```
sort Level desc, file.title
sort file.updatedAt descending
sort "Hit points"
```

- Fields separated by commas; each `asc` (the default, also `ascending`) or `desc` (`descending`).
- Values compare as in `where`: numbers as numbers, dates as dates, text alphabetically ignoring case.
- **Notes without the field go last**, whichever the direction.
- Ties are broken by title, so the order is always the same. Without `sort`, notes are in title order.

## limit

```
limit 10
```

At most that many notes, after sorting. A whole number.

## Mistakes

A query that cannot be read shows its mistake in place of the result, with where it is:
`Line 2, column 11: Expected a #tag or a [[note]], found "nowhere"`. The rest of the note renders as usual.

## Not supported (yet)

Compared with Dataview: no functions (`contains(...)`, `startswith(...)`, `length(...)`, `date(today)`), no
`links([[Note]])` (notes linking to a note), no `flatten`, `group by` or `task` queries, no inline `Field:: value`
fields (properties only), no `-` in `where` for "not" (write `not`), no single quotes. Scripting (DataviewJS-like,
in a sandbox) is a later idea.
