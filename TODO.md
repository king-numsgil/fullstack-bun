# TODO

Gaps, open questions and things noted for later. Discuss before building any of them. What is done leaves this file:
its decisions are in `docs/decisions.md`, how it works in the CLAUDE.md files.

## Open questions

### Dev: new route folders are not watched

Bun 1.4.5's dev server does not watch folders created after it started: a new route appears (the generated tree
changes), but edits inside its folder need a restart. `watchRoutes` warns once per new folder. A fix could be a
supervising dev process that restarts the server when folders appear.

### Bun APIs type-check in browser code

`tsconfig.base.json` sets `"types": ["bun"]` for every package, so `Bun.file(...)` in a `page.tsx`, `layout.tsx`,
`error.tsx` or a page's `route.ts` passes `bun check` and only fails at runtime, in the browser. The server-only guard
stops browser code from importing `app/routes/api/` or `server/`, but not from using Bun globals directly.

A fix could be separate tsconfigs: browser code (`app/` except `app/routes/api/`) without the Bun types, server code
(`app/routes/api/`, `server/`, `server.ts`, the framework's server parts) with them. Check first how `bun check`
handles several tsconfigs, and where shared files (`packages/framework/rpc/`, `router/`) belong.

### Head tags are browser-only

`@solidjs/meta` tags are set in the browser, so link previews and crawlers only see `app/index.html`'s static head.
Fixing it means rendering head tags on the server, at least for the matched route's title and meta.

### Query results are not checked against the tables

Every query names its row type (`db<Todo[]>`), and nothing checks it: a renamed column still compiles. An idea: after
migrating, codegen reads the dev database's schema and writes a type per table (`server/db.gen.ts`). That would still
not check a query's own columns against the type it names.

### Two apps' dev servers at once

Every app's dev server would run from the same workspace root and read the same root `bunfig.toml`, which is fine
while all apps use the same plugins. Two at once also need different ports (`PORT`) and Postgres clusters (each
app has its own `.data/`, but both default to port 55432). Not tried.

## Future plans

### numsgil.co as a PWA

Built 2026-12-10 (`docs/decisions.md`, "numsgil.co as a PWA"). Open:

- **Installed from the droplet on Android** (user's Pixel 10, 2026-12-10): works, Discord login included. The
  maskable icon's ear tips are cropped a little by the launcher (user: fine). Not yet seen: the 502 path behind the
  real nginx (`app/connection-cause.ts` is tested with a fake fetch).
- **iOS is untested**: nobody around has one. An installed app on iOS keeps its own cookies, so the Discord login,
  which leaves for discord.com and comes back, may sign in Safari rather than the app. Android opens it in a tab over
  the app and returns.

### MCP

Built (2026-12-04) and live since numsgil.co went up on the droplet (2026-12-08): procedures opt in as tools,
numsgil.co serves its filesystem tools at `/mcp` behind its own OAuth server. Decisions in `docs/decisions.md`; what Claude's clients send, and its connector
docs, in `docs/mcp-clients.md`. The goal behind it: the user's previous MCP server (notes plus image generation
through TAMS) moves onto numsgil.co. Open:

- **Results are text and images** (`tool.content`): no `structuredContent`/`outputSchema` or resources.
- **Image generation** is built (2026-12-10; `docs/decisions.md`, "Image generation and the Gallery"). Open:
    - **Not tried against the real Tensor.Art yet**: only the fake (`tests/fake-tams.ts`). `TAMS_API_KEY` is not in
      the app's `.env` nor on the droplet. How long a render takes with `upscale` and `count: 4` is not measured.
    - **The old renders' embeds**: the renders themselves are in production (md-mcp's `image-gen/renders/` and
      `renders-oui/`, 1381 calls, 2036 images, through `bun run import-renders`; 2026-12-11), but the old notes
      still name them by file (`[[<job>-<n>.png|label]]`), and the notes already moved name them in backticks.
      A file maps to its render exactly: `tams_job_id = <job>`, `position = n - 1`. `bun run
convert-render-links <vault>` rewrites the vault's links in place for copying by hand (2026-12-11); the
      notes already moved (Rosalie Guépin Renders...) still need theirs by hand.
    - **The Gallery's lightbox shows the original PNG**, several MB once upscaled: heavy on a phone's data (a
      mid-size WebP, like the thumbnail, would fix it).
    - **A render deleted on another device stays in an open Gallery** until a reload, unless it was made after the
      Gallery opened: older pages are fetched once, not live. Opening its ⓘ panel then says its details could not
      be loaded.
    - **A note does not refetch when a render it shows is deleted**: notes follow their space's tag, renders their
      maker's. The placeholder shows on the next fetch.
    - **The editor knows nothing of `render:`**: no completion, no live preview (the Preview pane shows it).
    - **Deleting a user** deletes their calls (`on delete cascade`) but leaves their files on the bucket.
    - MCP Apps (`ui`) could show a render as it finishes, to the user only.
- **MCP tasks, one process per database**: a task row names the process running it, and `resumeTasks` takes over
  those of any other, so two live server processes on one database would take each other's tasks. Fine on the
  droplet (one service); a heartbeat would be needed for more. `tasks/update` (mid-task input) is not served.
- **More filesystem tools**: full-text search and the query language, with names of their own. Attachments
  (`![name](address)`) have no file of their own.
- **The tool list is fixed** at startup, the same for every user: tools a user may not use (an admin's) are listed
  and refused when called. `subscriptions/listen` is answered by the SDK, and nothing is ever published on it.
- **The procedures' `.describe()`s and descriptions are the model's whole manual**: worth reading again after the
  first real sessions with Claude.
- **OAuth**: no grace period for the previous refresh token (a second refresh with it ends the grant; revisit if a
  client is seen refreshing twice). No DCR, so clients without a metadata document (MCP Inspector) cannot sign in.
  Pending consents and codes are in memory: lost on restart, which restarts the sign-in. `trustedClients` is
  unset: anyone's client may ask, and the consent page is the gate. Setting it needs each hosted app's `client_id`
  URL, which a real sign-in shows (the consent page names its host).
- Not planned for a first version: MCP subscriptions (live data), the stdio transport. Does not port from the old
  server: Dataview (numsgil.co has its own query language), the git history (note versions cover it).

### Pathfinder

Everything from the old Worker is ported: the rules, characters and spellbooks, their pages, and the one-off
spellbook import. Left:

- **MCP tools** for the rules.
- **Links to the rules' other kinds** (`[[class:wizard]]`, domains, deities...): only spells and feats have pages
  today, so only they link and embed.
- **Embeds of notes** (`![[Note]]`): not built (recursion, visibility per embedded note, refreshing the embedding
  note when the embedded one changes). In the editor, a rules embed is a link chip after its `!`; the card shows
  only in the rendered note.
- **Optimistic updates** on the spellbook, which the old app had: a tap waits for the server, then the live query's
  refetch. Worth measuring on a phone under latency if it feels slow at the table.
- **Searchable selects**: the long lists (filters, the character form's class and sources) are plain selects, where
  the old app had searchable ones. A combobox in the design system would replace them.
- **The spell level filter's look** (user, 2026-12-06): its logic is settled (a level with a class means that
  class's list, without one any list, as Archives of Nethys does; the user, a long-time player, confirmed it).
  Its control is too: "Cantrips / Orisons (0)" on a row, then 1 to 9 as a 3×3 grid of finger-sized chips. Still
  open: nothing says which list a level comes from (a hint like "Level 3 (any list)" or "(Wizard)" in the active
  filters).
- **Fewer trips on the spellbook** (from the 2026-12-06 audit, the user's "later"): an "Add to a spellbook" menu
  in a spell's dialog, and a "Prepare…" menu on each level of the Today tab (today, preparing means switching to
  the Spellbook tab).
- **Validate the codex on import** with a zod schema (raised 2026-11-30): the import trusts the file's shape, as the
  Worker's seed did, but checks every reference.
- **A spell or class that a spellbook uses cannot leave the codex**: the import fails whole, naming the table (my
  choice, open to change: the alternative is dropping those spellbook rows). A domain, bloodline... that a character
  lists can be removed (no foreign key, as on the Worker): it shows as "?".
- **Rules answers have no `Cache-Control`** (the Worker sent `max-age=3600`): procedures cannot set headers. The
  WebSocket makes it matter less.
- Rules text on AoN is OGL: fine for a private app; leave out Paizo's product identity if it ever goes public.

### Notes app follow-ups

- **Constructs with browser code** (a map's pan and zoom): the design is agreed and written in
  `apps/numsgilco/CLAUDE.md`, "Adding to the notes"; built with the first construct that needs it.
- **Where a space keeps settings** such as a fantasy calendar (a note of its own, or a column on `spaces`): undecided.
- **Queries**:
    - Property names in the editor's query suggestions: only keywords, built-in fields and tags today; the browser
      does not have the space's property names (a procedure listing them would).
    - The editor does not highlight the query language (it shows as plain code).
    - Each render with a query loads the space's visible notes (one query per render): fine at a person's scale,
      worth caching or narrowing in SQL if spaces get big.
    - `from [[Note]]` is the tree, not Dataview's "notes linking to it"; a `links([[Note]])` source could add that.
    - **Controls, follow-ups**: a page with controls fetches the space's notes again whenever its note is fetched
      again (any change in the space): 1.2 MB of JSON at 2000 notes (116 KB gzipped). Fine at a person's scale;
      narrow it (only the notes its parts can reach) or send changes only if spaces grow. The editor does not
      complete the settings of meters, plots and controls. Controls stay disabled in the editor's Preview.
    - **Widgets, later**: several series in one plot (with a legend), a styled plot tooltip that keyboard focus
      shows too (today a sample's hover is the browser's own `<title>` tooltip, and keyboards read the Values
      table), an explicit column order for a kanban (today the language's order). Editing other notes from a table
      or a kanban is not wanted (`docs/decisions.md`, Widgets).
    - **Overrides across a reload**: kept in memory only for now; `sessionStorage` per note would keep a reader's
      tried values through a reload (the user's idea, to revisit).
    - Renaming a note does not rewrite `[[links]]` in code: a `from [[Note]]` query, a vars block, a `= value`.
    - The editor does not complete or highlight inside vars blocks and `= values` (as with queries).
    - A note's vars are parsed again on every load (cacheable by id and version if spaces get big).
- **Code**: the editor does not color code inside fences (the rendered note does); languages without a Lezer
  grammar stay plain (`server/highlight.ts`); a text file over 256 KB shows as a card, not code.
- **`[[Note#Section]]`** links to the note and shows the text as written; no heading anchors yet.
- **Links across spaces** (the user, 2026-12-11, migrating Image Gen notes that point at worldbuilding): `[[...]]`
  only finds titles in the note's own space. Today's workaround is the note's address as a Markdown link
  (`[Note](/spaces/<id>/notes/<id>)`; a full `https://` address opens in a new tab), which is never hidden from
  readers, makes no backlink and dies silently with its note. To decide: the syntax (`[[Space/Note]]` is free,
  titles cannot hold `/`; or a prefix), visibility (the target space's rules, hidden as plain text like today),
  backlinks (`note_links` is per space), renames of a note or a space rewriting links in other spaces, and what
  the MCP tools and queries make of them.
- **A missing link offers a title that cannot be saved**: `[[A/B]]` (or a `\` in the target) is drawn missing, and
  a click opens New note with that title, which saving then refuses. Such a link should be plain text.
- **GM-only parts inside a shared note**: today a note is shared whole.
- **Property templates** per kind of note (a character, a formula sheet).
- **Search is `ilike`** on title and body, fine for one person's notes; Postgres full-text search when it is not.
- **A whole space refetches on any change in it** (one `space:<id>` tag): cheap at a person's scale. With 2000
  notes, each edit sends every open page the whole tree again (365 KB of JSON, `bun run seed` to reproduce); a
  smaller tree query (no `visibility`, no `updatedAt`) or sending only what changed would cut it.
- **Moving a note in a big space** is a `<select>` of every note, indented by depth: usable at 2000, not pleasant.
  Drag and drop in the sidebar, or a searchable picker.
- **Branches open or closed are forgotten** on reload; localStorage per space would keep them.
- **Tab titles lose to the page around them.** On a space's New note and Trash pages the tab says the space's
  name, and a spell opened over a spellbook shows either name, by timing: `@solidjs/meta` keeps the most recently
  mounted `<Title>`, and the outer page's mounts after its data arrives, which can be after the inner one's.
  Found by `apps/numsgilco/tests/production.test.ts` (it checks those pages by content); dev does it too.

### LLM chat (numsgil.co)

Planned 2026-12-16, to replace the user's OpenWebUI; the design is in `docs/decisions.md`, "LLM chat in
numsgil.co". Build order:

1. **Framework**: pushing a payload to a socket group (Bun's `ws.publish`, over `socketGroups`), with a testbed test.
2. **Server**: migration `0013_chat.sql` (providers, models' parameters and capabilities, projects, chats,
   messages as a tree, the user's title settings; if the tools proposals below are accepted, the `steps` column
   and the `awaiting_approval` status), key encryption (`CHAT_SECRET`), the provider client (SSE parser, the
   address check, `reasoning_content`) with a fake provider for tests, the generation job, title generation.
3. **Procedures**: providers, projects, chats and messages (send, regenerate, edit, switch sibling, stop, rename),
   with access tests (owner only; a linked note through `notesVisibleTo`).
4. **Pages**: `app/routes/chat/` (projects and chats in the sidebar, the chat, settings), a browser test, an entry
   in `production.test.ts`.
5. **Deploy**: `CHAT_SECRET` in `docs/deploy/`; then the CLAUDE.md and the user's docs.

Later or open:

- **The app's MCP tools in a chat** (the user's idea, 2026-12-16): a plan only, not a go-ahead to build.
    - **How**: the procedures with a `tool` option offered as OpenAI `tools`, called in process through the same
      core as `/mcp` (a framework export over `runProcedure` and the tools' JSON Schemas), as the chat's user, so
      middleware and `notesVisibleTo` apply; results go back as `role: "tool"` messages, looped until the model
      answers without calling one, under a cap on rounds.
    - **Capabilities are set by hand per model** (`/models` does not report them): `vision`, `tools` (tool calls
      supported) and the context length (for trimming, below), on the model's row beside its default parameters.
    - **Which tools: `model → project → chat`**, like the parameters: each level a partial map of tool to on or
      off, a later level winning, the merged result shown with where each value comes from. The model's `tools`
      flag is a ceiling, not a level: without it, no tools whatever the project or chat says.
    - **Vision changes what image tools answer, not whether they are offered**: with it, `generate` and
      `get_render` give images (as a user message's image parts, OpenAI tool messages being text); without it,
      text with the renders' ids and links (enough for `![[render:<id>]]` in a note). When a chat switches to a
      model without vision, earlier images go to it as a text placeholder.
    - **Proposed, to decide: storing tool calls.** One row per assistant turn, with a `steps` JSON column holding
      its tool calls and results in order (renders kept by id, never image data). The tree then branches only on
      real messages, and regenerate redoes the whole turn, tool calls included. Separate tool rows would follow
      the OpenAI format more closely but clutter the `‹ n/m ›` branches.
    - **Proposed, to decide: confirming changes.** `write_file`, `edit_file`, `delete_file` and `generate` ask
      first by default, with an "ask first" on or off at each `model → project → chat` level like the other
      settings. Either way, `0013_chat.sql` reserves an `awaiting_approval` message status, so the job can pause
      mid-turn without a second migration.
- **Long RP chats past the model's context**: nothing trims them yet.
- **Importing OpenWebUI's chats and prompts** (its `webui.db` is SQLite, which Bun reads).
- **Searching chats.**

### Sending email through FastMail (hypothetical)

Only an option, if an app ever needs email: verification, password reset, notifications. Nothing needs it today. The
user's own mail is on FastMail.

What was found (2026-11-30, FastMail developer docs and RFC 8621):

- **JMAP, not SMTP**: FastMail's JMAP API is HTTPS and JSON, so sending is a few `fetch` calls with no dependency
  (Bun has no SMTP client; SMTP would mean nodemailer or hand-written SMTP and MIME). Roughly 100 lines.
- **Flow**: an API token (Settings → Privacy & Security → Manage API tokens) in `.env`, sent as
  `Authorization: Bearer`. Once: `GET https://api.fastmail.com/jmap/session` for the account id and API URL, and
  `Identity/get` for the sending identity. Per message, one POST with `Email/set` (create the message) then
  `EmailSubmission/set` (send it; `onSuccessUpdateEmail` / `onSuccessDestroyEmail` keeps it out of Sent if wanted).
- **Token scope**: as little as sending needs (`urn:ietf:params:jmap:submission`, plus mail to create the message; to
  confirm). It sends as the user: use a dedicated identity (`noreply@` on their domain).
- **Limits**: FastMail is a personal mailbox, not a transactional service: fine for low volume, sending limits not
  looked up. Behind a small mailer interface, a transactional provider could replace it later.
- **Tests and dev never send**: a fake mailer that records messages in tests (to assert on links), the console in
  dev, FastMail in production only.
- Tension to keep in mind: production apps log in through OAuth, not passwords, so email there would mostly be
  notifications, not password resets.

## Design system follow-ups

- **Few interactive components**: `dialog` (a recipe for the modal `<dialog>`), `Menu`, `CommandPalette` and
  toasts. No tooltips, tabs or general comboboxes yet (the Pathfinder pages want a combobox). `toggleSwitch` is only a
  style; the page handles the click. The three hand-drawn icons in `icons.tsx` predate Lucide and could move to it.
- **More toasts in numsgil.co**: only deleting a note uses one. Other quiet actions could confirm with one (pinned,
  saved), and deleting from the trash for good or forgetting old versions still asks with `confirm()` (those cannot
  be undone).
- **Leaning toward platform primitives, built as they are needed** rather than a full kit up front: `<dialog>` with
  `showModal()` (focus trapping, Escape, a backdrop), the `popover` attribute (light dismiss, the top layer), CSS
  anchor positioning. Each piece a small Solid component with a recipe for its look. A headless library skinned with
  recipes is the alternative, but most target Solid 1: check one against Solid 2 first. Portals are probably
  unneeded: `<dialog>` and `popover` render in the top layer.
- **`Menu` and `CommandPalette` place and search by script**: CSS anchor positioning would place the menu without
  measuring; browser support not checked. The palette's ids are fixed (`palette`, `palette-input`...), so a page
  holds one. `AppShell` keeps its drawer in its module (so `revealSidebar()` works from anywhere): one per page too.
- **numsgil.co's `Modal`** (`app/routes/_parts/modal.tsx`: a `<dialog>` with a title bar, focus on the title,
  full-screen on phones) is generic: a candidate for the design system once a second app wants one.
- **A separate component package** (`@numsgil/ui`, a Panda design system extending `@numsgil/design`) once there are
  enough components to justify it. Panda supports design systems that extend each other; not tried.

## Auth follow-ups

- **Discord login**: no renaming (the username is Discord's at the first login, for good). The Discord access token
  is dropped after reading the account, never revoked or stored: fine while only `identify` is used. The testbed does
  not mount it, so a framework change to it is checked through numsgil.co's tests.
- **The per-IP attempt limit sees the proxy's IP behind a proxy**, so it would block everyone at once. It needs an
  option to trust `X-Forwarded-For` from a known proxy.
- **Attempt limits live in memory**, per process, and reset on restart.
- **A role changed with `bun run set-role` reaches open WebSockets only when they reconnect.** The command runs in
  another process and cannot close them (HTTP calls see the new role at once). Sockets are already grouped by user
  (`user:<id>`), so an in-app way to change roles would close them with `rpc.disconnect`: procedures would then
  need a way to reach it (through `ctx`, say).

## Database follow-ups

- **Local text sorting may differ from production.** The local cluster uses Postgres's built-in `C.UTF-8` locale
  (the same on every machine). Production's collation is whatever its cluster was created with
  (`select datcollate from pg_database`); `order by` on text can differ between the two.
- **Two test runs at once interfere.** Each run drops every leftover `test_` database when it starts, including those
  of a run still going, and recreates `test_template`.
- **Migrations are not checked for edits.** A migration edited after it ran, or deleted, goes unnoticed. A checksum
  column in `_migrations` would catch both.

## Small things

- **Live queries: test the late answer after unmount.** `createLiveQuery` ignores an answer that lands after its
  owner was disposed (it used to subscribe forever), but only the out-of-order case has a test
  (`tests/router.test.ts`, "a late answer for the previous params...").
- **Live queries: a failed call keeps the previous subscription.** When the latest call throws, the listener from the
  call before it stays (for the old input's tags). Harmless today, since an invalidation refetches the current input,
  but untidy.
- **Tags functions must come after `handler`.** A `tags`/`invalidates` function that takes the result or `ctx`,
  written before `handler`, makes the procedure's result type `unknown` (TypeScript infers object literals left to
  right). Documented on `createProcedures`; a builder shape that avoids it would be nicer.
- **`@numsgil/framework/router/route.ts` shares its name with pages' `route.ts`.** Possibly confusing when reading; a
  rename (`define.ts`?) was suggested but not decided.
