// The query language of ```query blocks: a subset of Obsidian Dataview's (DQL), so simple
// Dataview queries work as written. Parsed here (shared: plain TypeScript), run on the
// server (server/query/). The reference is docs/queries.md: change it with the language.
//
//   table Class, round(Gold / Weight, 1) as "Gold/kg"   the output: list (the default), table
//                                   or cards, and what to show: any expression, `as` a label
//   from #character and -[[Graveyard]]  where from: #tags (sub-tags included) and [[notes]]
//                                   (what is inside them), with and, or, - (not), parentheses
//   where Level >= this.MinLevel    which notes: comparisons, and or not, arithmetic, functions
//   sort Level desc, file.title     the order. limit 20: how many.
//
// The pieces, each its own file under query/: ast.ts (what a parsed query is), tokens.ts,
// parse.ts, fields.ts (field names, `file.` ones), functions.ts (names and arguments), vars.ts
// (```vars blocks: a note's values and functions). A caller that only parses, like the editor,
// needs nothing else; server/query/ runs what this parses.

export * from "./query/ast.ts";
export * from "./query/fields.ts";
export * from "./query/functions.ts";
export * from "./query/vars.ts";
export { parseExpression, parseQuery } from "./query/parse.ts";
