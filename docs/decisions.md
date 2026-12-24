# Decisions

Choices made with the project's owner, with the reasons known at the time. How the resulting pieces work is in
`CLAUDE.md` ("Using the framework") and `packages/framework/CLAUDE.md` ("Internals"); gaps and open questions are in
`TODO.md`.

## Foundations (2026-11-28)

- **Bun does everything, no Vite.** Vite middleware with Bun was painful in past projects, and Bun's built-ins
  (bundler, dev server, tests, `bun check`, `bun fmt`) are fast and cover what is needed.
- **SPA first.** Every project this is for has been an SPA. The router and compiler stay open to SSR later.
- **Data layer: typed RPC plus route loaders, over one WebSocket**, with the server pushing invalidations. A
  WebSocket-heavy framework was enjoyable before. There are no route actions: mutations are procedures.
- **RPC over HTTP too**, at `/api/<namespace>/<name>`: plain JSON by default, seroval when asked for
  (`Accept: application/vnd.seroval+json`). The WebSocket always uses seroval.
- **Solid 2**, with `@solidjs/compiler` (not `babel-preset-solid`).
- **Panda CSS for styling**, replacing vanilla-extract. vanilla-extract needed a ~300-line Bun plugin relying on Bun
  HMR internals, and CSS modules crash Bun 1.4.5's dev server with HMR on. Accepted tradeoff: a style edit remounts the
  component, so app state should live in module-level stores. `css()` / `cva()` only, no `jsxFramework` (its Solid
  output targets Solid 1).
- **Our own router**, rather than wrapping `@solidjs/router` 2.x, whose data APIs overlap the RPC layer.
  **File-based routing through codegen** on top of it: the generated `app/routes.gen.ts` and `server/api.gen.ts` are
  committed, and generation runs inside the dev server (no extra watcher process).
- **The server stays dumb:** the build writes the "/" page's `modulepreload` into the HTML, so no route manifest is
  needed at runtime.

## The framework as a workspace package (2026-12-01)

The framework lives in `packages/framework/` as `@numsgil/framework`, and apps in `apps/` (today `apps/testbed/`, the
todo app; the real app later), in one repo with Bun workspaces. The goal: app sessions use the framework without
reading its internals, and the boundary is clean before the real app moves in.

- **One repo, not two.** A separate repo (the framework as a git dependency) separates more strongly, but every
  framework change an app needs would mean two repos and `bun link`. Splitting later is easy now that the boundary
  is clean.
- **Imported by package name, no build step**: `exports` maps each entry to a `.ts` file. Generated files import it
  the same way.
- **A few entries, not every file** (decided right after the split, which first exported `./*`): browser entries
  (`/router`, `/rpc/client`, `/rpc/solid`, `/auth/client`, `/errors`...) and grouped server ones (`/server`, `/db`,
  `/testing`). Internals stay private, and tests use the same entries as apps (`/testing` carries the wire format).
- **Server entries map the `"browser"` condition to a stub** that the dev plugin and the build report, naming the
  importer. A probe showed both the dev server and `Bun.build` honor the condition. `"browser": null` was the
  zero-code option, but its error from Bun ("Maybe you need to bun install?") misleads; the owner chose the stub.
  This also closed the gap where framework server code was not covered by the server-only guard.
- **Isolated installs** (Bun's default for new workspaces): each package imports only what it declares. It caught the
  testbed using `seroval` through the framework. The framework depends on the `@embedded-postgres/<platform>`
  packages directly, the only part of `embedded-postgres` it ever used.
- **App paths stay conventions**: every command runs from the app's folder and the framework resolves `app/routes/`,
  `server/`, `db/migrations/` and `.data/` against it (`appRoot()`), so no config was needed. A config is worth it
  only if an app ever needs a different layout.
- **The dev server runs from the workspace root** (decided after the design package moved out): Bun 1.4.5 only
  watches files under the folder it runs in, so from the app's folder neither the framework nor the design
  package hot-reloaded. `numsgil-dev` starts the hot server at the root with `NUMSGIL_APP_ROOT` naming the app's
  folder (read through `appRoot()`) and the app's `.env` files passed with `--env-file`. Checked: no "will not be
  watched" warnings, a design component edit hot-reloads in about 100 ms without a page reload, and a framework
  server file edit reloads the server.
- **Commands are package bins** (`numsgil-dev`, `numsgil-build`, ...) that an app's scripts call.
- **Tests stay with the testbed**: most are framework tests that use the todo app as their subject. The real app
  gets its own.
- **A CLAUDE.md per level**: the root has how to work and how to use the framework; the framework's internals and
  gotchas are in `packages/framework/`, the testbed's tests in `apps/testbed/`. Nested files load only when their
  folder is touched.

## The design system as its own package, a Panda design system (2026-12-01)

Numsgil moved out of the framework into `packages/design/` (`@numsgil/design`), with the components every app can
share (`Crown`, `ThemeToggle`). The framework no longer depends on Panda or the fonts.

- **Built with `panda lib`, consumed with `designSystem`** (Panda 2), not as a plain preset. Shared components need
  their styles: a component in a package cannot import an app's generated `@/styled-system`. `panda lib` gives the
  package its own `styled-system` (`@numsgil/design/css`, `/recipes`) and ships its components' extracted styles in
  `dist/panda/`, which the app's Panda merges without scanning the package. A plain preset would have worked for
  tokens and recipes alone.
- **Checked with a spike first** (`.spike-design/`, deleted): types and `strictTokens` in the app (a non-token color
  is a type error), the component's CSS in the app, colors in the dev server and in a production build, and style
  edits during dev (package watcher → app watcher → CSS reload). Code edits in the package hot-reload since the dev
  server runs from the workspace root.
- **Generated output is git-ignored** (`styled-system/`, `dist/`): an app's `codegen`, `build` and `dev` build the
  design package first (`bun run design`, the `dev:design` watcher).
- **Components stay in `@numsgil/design` for now.** A separate `@numsgil/ui` (a design system extending this one) can
  come once there are enough components.

## Database: PostgreSQL, local through embedded-postgres (2026-11-30)

Apps built with this framework use PostgreSQL in production (a v18 server). Locally, `embedded-postgres` installs the
real Postgres binaries from npm: no Docker, WSL or system install. Its versions read like `18.7.0-beta.19` (Postgres
18.7; "beta" is the npm wrapper's own status) and its `latest` tag is a Postgres 19 beta, so the version is pinned. Its
postinstall, which Bun blocks, re-creates the shared-library symlinks (`libpq.so.5` to `libpq.so.5.18`) listed in
`native/pg-symlinks.json`. The list is empty on Windows; on Linux and macOS `initdb` cannot load without them, so the
framework creates the missing ones itself before running a binary, rather than every app listing the packages in
`trustedDependencies`.

The local cluster runs with `fsync=off` (2026-12-02): it holds only dev and test data, and an OS crash or power loss
that corrupts it costs a fresh `.data/postgres`. A killed server is still safe. With fsync on, the first
`DROP DATABASE` of a test run forces a checkpoint that fsyncs every file the test databases' copies wrote: 4.4s on
WSL2's virtual disk, past the 5s `afterAll` limit. With it off, the suite passed in 22.6s instead of 44s there.

Only its binaries are used: the framework runs Postgres's own `initdb` and `pg_ctl`. On Windows, `embedded-postgres`
stops the server with `taskkill /f /t` and does not wait for its child processes, and a leftover PG18 `io_worker` then
kept the next start from working. `pg_ctl stop` shuts down cleanly, and the server it starts outlives a crashed dev
server, to be reused by the next start.

Every Ctrl+C in `numsgil-dev` waits for that clean shutdown (2026-12-02); a second one used to give up and leave
Postgres running. On Linux one Ctrl+C arrives twice (from the terminal, and forwarded by `bun run`), so every Ctrl+C
gave up there. No debounce brings the escape back: if a shutdown ever hangs, closing the terminal or killing the
process is the way out, and the next start reuses the Postgres left running.

A spike compared it with PGlite (Postgres compiled to WASM, served to `Bun.SQL` through `pglite-socket`), with the same
checks through `Bun.SQL`:

| Check                                           | PGlite 0.6.1                   | embedded-postgres 18.7         |
| ----------------------------------------------- | ------------------------------ | ------------------------------ |
| Startup                                         | 1.9 s (in memory)              | 6.6 s initdb once, then 135 ms |
| Types, errors, transactions, savepoints         | ok, only with `prepare: false` | ok                             |
| 50 parallel 20 ms queries                       | 1085 ms (one at a time)        | 207 ms                         |
| Query while another request's transaction waits | blocked until it ends (300 ms) | 4 ms                           |
| `FOR UPDATE NOWAIT` on a locked row             | hangs                          | fails at once (`55P03`)        |
| LISTEN/NOTIFY                                   | never delivered                | ok                             |
| Database copied from a template                 | 23 ms                          | 310 ms                         |

PGlite runs one backend for every connection: Bun's named prepared statements collide (`"P0" already exists`), and an
open transaction stalls every other request. Locking and LISTEN/NOTIFY, where bugs hide, would behave unlike
production. DuckDB was ruled out without a spike: a different engine with a Postgres-like dialect, which `Bun.SQL` does
not speak. A dev database on the production server was ruled out too: it shares that machine and its data.

- **The dev server starts the database**, waits until it is healthy, and runs pending migrations before serving. Tests
  use the same startup routine, so they never start before the database is ready.
- **Queries are raw `Bun.SQL`** tagged templates: the SQL that runs is the SQL written, with no query builder or ORM.
- **Migrations are plain `.sql` files**, run in order.
- **Procedures reach the database through `ctx.db`**, and helpers take it as an argument (`addTodo(ctx.db, title)`).
  Everything is visible at a glance, and a test server can run against its own database. A module-level `sql` was
  ruled out because test files share one process, so they would share one database. So was an `AsyncLocalStorage`
  global that follows the call: easy to use, but whether code runs in a transaction would no longer be visible.
- **Transactions are explicit**: a handler opens one with `ctx.db.begin(...)` around the queries that need it, and
  passes `tx` to helpers. Nothing is wrapped automatically, so a handler that awaits an external API never holds a
  transaction (and a pool connection) while it waits.

## Auth: home-made username and password first, OAuth later (2026-11-30)

The first login method is a username and a password, built on what Bun ships (`Bun.password`'s argon2id,
`crypto.getRandomValues`, `Bun.CookieMap`), with sessions in Postgres. No email: no verification and no password reset.
It keeps the whole stack local, so it can be built and tested without an outside service.

OAuth (Discord) was weighed first: it hands password storage, recovery and abuse handling to the provider, but needs
a registered redirect URL and an outside service to try. It came after, as another way to log in to the same users
and sessions.

Confirmed on 2026-12-04, after weighing both together: **production logs in through Discord only**. With no email,
a forgotten password could only be fixed by hand, and a password store is one more thing to keep safe; Discord
handles recovery, two-factor and abuse. Passwords stay for dev and tests, which need no outside service.

Built the same day, and the user went further: **numsgil.co has no password login at all, dev included**
(`createAuthRoutes({ passwords: false })`); its tests log in through a fake Discord (`startFakeDiscord` from
`/testing`), so they still need no outside service. The testbed keeps passwords: it is where the framework's own
password routes are tested. Also decided then:

- **Anyone with a Discord account may sign up**: no allowlist.
- **The admin is named by Discord id** in the environment (`DISCORD_USER_ID` for numsgil.co, passed as `admins`),
  promoted at each login; `set-role` still demotes.
- **A Discord account is a user, keyed by Discord's id** (`discord_accounts`), never by name: a renamed Discord
  account stays the same user. The first login takes Discord's username, with "-2"... when taken here.
- **The login state lives in a short-lived HttpOnly cookie** (state, PKCE verifier, where to go next), not in
  memory: a restart mid-login costs nothing, and the state check ties the callback to the browser that started it.

- **Login, signup, logout and password change are HTTP routes** (`/auth/*`), not procedures: procedures never see the
  request, and most calls arrive over the WebSocket, which cannot set a cookie. Afterwards the browser reconnects its
  WebSocket, since a socket's context is built when it opens.
- **Logging out closes that session's sockets** in every tab (the RPC server groups sockets by session), rather than
  re-reading the session on every call: no tab stays logged in, at no cost per call.
- **Tables**: `users`, `passwords` and `sessions`; Discord later added `discord_accounts` next to `passwords`.

## Authorization (2026-11-30)

Three levels, each on something that already existed:

- **Which procedures**: folder middleware. `(authed)/` requires a user; `(authed)/(admin)/` requires the admin role,
  with an `admin` builder that types it. Roles are a checked `users.role` column (`user`, `admin`), enough for the
  testbed; several roles per user would become a `user_roles` table, visible only where `ctx.user` is built.
- **Which rows**: ownership in the SQL itself (`where ... and owner_id = ...`), through functions in
  `server/policies.ts` so each rule lives in one place (groups or sharing would change those functions and add a
  memberships table, not the procedures). A row the caller may not see answers NOT_FOUND, like one that does not
  exist. Postgres row-level security was set aside: it needs a transaction per request (`set local`), against the
  explicit-transactions decision; it could come later as a safety net.
- **Which live updates**: a socket hears a tag only after a live query that returned it succeeded; the server
  subscribes it then, and clients cannot subscribe on their own. A separate rule per tag was the alternative, but it
  would restate the queries' rules, and drift between the two would leak silently. Tags are scoped per user where it
  matters (`todos:owner:<id>`), so nobody learns when someone else's data changes.

The first admin is made with `bun run set-role <username> admin`, not from the UI. The browser knows the role (it is in
`auth.me`), to show admin-only entries; hiding them is comfort, the server refuses anyway.

## Route folders: route.ts always belongs to the page

A folder has one of two shapes. With `layout.tsx`, it is a shell whose children (`page.tsx` as `""`, plus child
folders) replace each other in its outlet. With only `page.tsx`, it is a page of its own (`page: true`) that matches its
own URL with an empty outlet, and child folders render inside it while it stays on screen (a detail pane, a modal over
a list).

`route.ts` and `error.tsx` always belong to `page.tsx`, so layouts have no loader or error screen. Letting layouts take
them made it ambiguous which of the two a `route.ts` belonged to.

## Middleware: the folder decides what runs

`_middleware.ts` in `app/routes/api/` runs around every procedure in its folder and below, on both transports.
`(group)` folders add no name, so part of a namespace can sit behind middleware.

The folder is the runtime boundary: the generator wraps each procedure in `guard()` calls, so a procedure cannot opt
out, whatever it imports. The builder (`createProcedures<Ctx>()`) only decides the types, and type checking fails when a
procedure expects more context than its folders provide.

## Design system: Numsgil (2026-11-30)

The framework has its own look, named after the owner's handle (King Numsgil, a goblin king), so every personal
project built on it starts out looking like theirs. It was chosen in two rounds of side-by-side prototypes of the
same screen (a worldbuilding note, a Pathfinder initiative tracker, a stat block, form controls):

- Round 1 offered four directions: Grove (Catppuccin-like pastels, rounded), Vanguard (game HUD: square cuts,
  uppercase, hover sweeps), Workbench (quiet IDE look) and Ledger (wonky serif, tabletop rulebook, goblin green).
  The owner picked "Vanguard's shapes and motion with Ledger's colors and fonts".
- Round 2 offered three blends, differing in how much of the serif survived. **Field Manual** won: tracked
  uppercase for the interface, Fraunces for titles and reading, Recursive (its mono axis) for numbers.

Choices made with it:

- **A Panda preset (now `packages/design/`)**, used _instead of_ `@pandacss/preset-panda`: under `strictTokens`, only
  the system's own palette and scales can be used.
- **Self-hosted fonts** (Fontsource variable packages, every axis): pinned, offline, no request to Google.
- **Dark by default, light follows the OS**, plus a toggle that remembers the choice (`data-theme` on `<html>`, which
  wins over the OS both ways). Done in CSS, so there is no flash and no inline script.
- **Motion is part of the identity**: hover sweeps, a looping light band across the current table row (the owner
  liked the loop; it spans the whole row), a shake on damage. All of it stops under `prefers-reduced-motion`.
- **Square corners everywhere**: `radii` has only `none` and `full`.
- **The owner's goblin avatar is the logo and favicon** (2026-12-02), in full color, replacing the gold `Crown` in the
  app bar. It lives in the design package (`assets/`), so every app gets the same mark. `Crown` was then deleted.
- Pathfinder pieces (initiative tracker, stat block) stay out of the system; they belong to that app's own section.
- **Prose in the sans** (2026-12-02), on a designer's advice: long reading is easier without serifs. The `prose` text
  style is Recursive at its plainest (`CASL 0`); Fraunces stays for titles.
- **An app shell with a left sidebar** (2026-12-02): `AppShell` puts a full-width top bar (brand, then the account and
  theme toggle on the right) over a sidebar for navigation and the page, which takes the rest of the width (pages set
  their own reading widths). From `md` the sidebar is a sticky column; below, a drawer behind a menu button. The
  window scrolls, not an inner panel, so the router's scroll-to-top and sticky elements keep working.
- **The cut corner has an edge** (2026-12-02): `clip-path` cut the border off along the diagonal, which only filled
  buttons hid. The button's `_after` draws that edge in the border's color and width.
- **Quieter controls** (2026-12-02), after an audit of the notes app with the owner, who found it "too loud" and
  "empty and unbalanced" (not too boxy, not the colors). Tracked uppercase stays for section headings, field labels
  and tags; buttons and nav links are normal case, semibold, keeping the cut corner and the sweep. Kanka is the
  reference for structure, kept general rather than game-specific.

## Head tags: @solidjs/meta components inside pages

Pages render `<Title>`, `<Meta>`... where they need them. Solid 2 does the work (`useHead` in `@solidjs/web`, no
provider): the most recently mounted tag wins and the previous one comes back when it unmounts. In an SPA this is
browser-only, so link previews see only `app/index.html`'s static head (see `TODO.md`).

## The notes app, numsgil.co (2026-12-02)

`apps/numsgilco` is the user's own app, named after their domain. Notes came first; the MCP server and the Pathfinder
rules joined it after (their own sections, below). Its notes hold two worlds, a game design document and physics research, so
**nothing is specific to worldbuilding**: no entity types, just notes.

- **Spaces of notes.** A space (a world, a project, a topic) has members: one owner, editors, readers. A note has a
  parent (a tree, Kanka-style), free tags, free key/value properties, and a Markdown body. Site admins have no access
  to spaces they are not in.
- **Titles are unique per space, case ignored**, like file names in Obsidian: `[[links]]` name notes by title, and
  backlinks come from a `note_links` table rewritten on every save. Renaming a note does not update links to it yet.
- **Sharing with players is per note**: private (owner and editors), all members, or shared with chosen readers.
  What a caller may not see is NOT_FOUND, in links and backlinks too: a link to a hidden note renders as plain text.
  Changing a note one can read but not edit is FORBIDDEN.
- **The server renders Markdown** with `Bun.markdown.html` and sends HTML, so readers never get the source. Raw HTML
  is escaped, link and image addresses are allow-listed (http, https, mailto), and `HTMLRewriter` turns wiki links
  into the reader's links. (The editor started as a textarea; it is CodeMirror now, below.) Links to other sites
  (`http:`, `https:`, not an attachment) open in a new tab (user, 2026-12-11); the app's own are relative and stay.
- **Math: Temml, with Noto Sans Math.** Temml writes MathML (about 1 KB and 0.2 ms per formula, against KaTeX's 7.7 KB
  and 0.5 ms, measured with physics formulas in a spike), which browsers draw natively with a math font. Libertinus
  Math was dropped: its large delimiters did not stretch. Fontsource's CSS for the font limits it to Latin characters,
  so `app/math.css` declares it itself. `\xrightarrow` does not stretch in Chromium; the user does not mind.
- **Math is swapped out before Markdown**, because Bun 1.4.5's `latexMath` option does nothing and Markdown escaping
  eats TeX backslashes. `$…$` and `$$…$$` outside code become placeholders, Temml renders them after (Pandoc's rule:
  no space inside the dollars, no digit after the closing one, so `$5 and $6` stays text).
- **Spaces and notes are identified by ULIDs**, not integers: URLs read `/spaces/01JD…/notes/01JD…`, and the id
  carries the creation time, so there is no `created_at`. The server makes them (`server/ulid.ts`, no dependency);
  Postgres checks their shape through a `ulid` domain with collation "C". Users keep the framework's integer ids.
  The migration was edited in place: the app had no real data yet.
- **One sidebar**: "Spaces" with the caller's spaces under it, then the open space's notes (filter, tags, tree).
- **Layout after the style audit** (2026-12-02): pages fill the width and use it rather than sit in a corner. Home
  shows the spaces as cards. A space's front page has its big name and its settings (rename, role, Members); inside
  the space (a note, the editor, members) a breadcrumb bar replaces it: the space, the note's parents, the note, and
  New note. A note reads as text on the page with a rail on the right (properties, tags and who can read it, the
  notes inside it and mentioning it), its portrait at the top. Dates read "2 Dec 2026".
- **The space's front page is a dashboard** (2026-12-02): under the name, a description (Markdown with links and
  math, rendered like a note's text; the owner writes it in place, like the name), the pinned notes, and the notes at
  the top of the space, as cards (tags, how many notes inside, date), with what changed lately in a rail. Owner and
  editors pin from a note's page; a pin belongs to the space, not to a person, and is not an edit (the note's date
  stays). Readers see only the pins they can read. More than 48 notes at the top are left to the sidebar's tree.
- **Renaming a note rewrites the links to it** (2026-12-02): saving a new title changes every `[[Old title]]` in
  the space (its notes, the renamed one included, and the description) to the new one, sections and labels kept,
  code left as written, in the same transaction. Not an edit of those notes: their dates stay. A change of case
  only rewrites nothing (links ignore case). Chosen over linking by id: the Markdown stays what it says.
- **Stored files: an S3 bucket in dev and production, a folder in tests** (2026-12-02). No app folder is the same
  in dev, tests and production (production runs from `dist/`, which every build empties), so production has
  nowhere on disk to keep files. Cloudflare R2 (bucket
  `numsgilco-r2`, free up to 10 GB, no egress fees) through `Bun.s3`, its keys in the app's git-ignored `.env`. It
  replaced a DigitalOcean Space the same day; the code only knows S3, so either works. Tests use a folder under
  `.data/` behind the same interface, so they run offline, except one test file that checks the real bucket (write,
  read back, signed link opens, bare address refused, public address opens, delete).
- **Files uploaded into notes are public, at cdn.numsgil.co** (2026-12-02): portraits, maps and the like are linked
  as `https://cdn.numsgil.co/<key>` (`S3_PUBLIC_URL`), the bucket's custom domain, so the app never serves them.
  Accepted: the note's text stays private in the database and app, but anyone with an image's URL can open it, a
  reader removed from a space keeps the URLs they saw, and a deleted image stays in Cloudflare's cache until it
  expires or is purged. Keys are unguessable (ids, not titles). On R2 a bucket is public or not as a whole (per-file
  `public-read` is accepted and ignored), so every file in `numsgilco-r2` is public. (Measured on the DigitalOcean
  Space before: its CDN refused signed links, so private files could not use it either.)
- **How uploads work** (2026-12-02): an image goes up through the app (`POST /uploads/<space id>`, the bytes as the
  body), which checks the caller is the owner or an editor and recognizes the image by its first bytes (PNG, JPEG,
  GIF, WebP, AVIF; SVG refused, since it can carry script), at most 10 MB. It is stored as
  `spaces/<space id>/<file id>.<ext>` and recorded in `files` with its URL. A note has one portrait (the top of its
  rail); images in its text are plain Markdown, `![name](url)`, inserted by the editor. Dev uploads into the same
  bucket as production (keys never collide: ids); tests use a folder.
- **Unused uploads are swept once a day** (2026-12-03), to reclaim storage: `files.sweep` deletes files more than
  24 hours old that no note uses (portrait, or the file's id in a body or properties) and no space's description
  mentions, in any space. The age leaves unsaved uploads alone; a sweep rather than deleting on save keeps
  cut-and-paste and undo safe. It runs in the server (dev and production) through an in-process `Bun.cron("@daily")`.
  It works from the `files` rows, never by listing the bucket, since dev and production share it. Cloudflare's cache
  is not purged: the goal is the bill, and cached copies expire on their own.
- **Any file can be attached, public like images** (2026-12-03): scripts (math sims), zips and the rest, up to
  50 MB (images stay at 10). "Private" for the user means "mine", not personal data: an unlisted address is enough,
  so attachments go in the same public bucket, not the private one planned for the MCP. What a file is still comes
  from its bytes: text, a zip or bytes, stored as `.txt`, `.zip`, `.bin` (so `.ts` is never served as a video
  stream) and always with `Content-Disposition: attachment` under its own name (a link's `download` attribute does
  nothing across sites), so an HTML or SVG file downloads rather than opening. Zips are uploaded and downloaded
  only, not browsed. Nothing runs: a sandbox for scripts is a later idea.
- **Notes show text attachments as code, colored on the server** (2026-12-03): `![name](address)` alone on its line
  embeds the file; elsewhere it is a link with the size. The text of a file up to 256 KB is kept in `files.text`
  at upload, so rendering never reads the bucket (uploads never change, so the copy never goes stale), and a note's
  history shows exactly what each version embedded. Code fences and embeds are colored by Lezer's grammars (the
  parsers CodeMirror uses) rather than a separate highlighter. Their colors are Catppuccin (the user's favorite
  coding theme): Mocha in the dark theme, Latte in the light one, each on its own background, so code blocks stand
  apart from the page on purpose. All in `_parts/code-theme.ts`.
- **Drawings are ` ```svg ` blocks, shown as images** (2026-12-23): the source is in the note, so Claude writes one
  with the file tools it has and a drawing is versioned with its note; no upload, no new tool. It is shown as an
  `<img>` with a `data:` address, where browsers run no script and load nothing external, rather than put in the
  page's HTML, which would need a sanitizer of our own. The cost: no links inside, and the page's styles and fonts do
  not reach it. So each drawing is given a copy of the theme's colors (user): `var(--accent)` and the rest of the
  design system's `palette.ts`, with `currentColor` as the text's, about 1 KB each. `prefers-color-scheme` inside
  the SVG follows the page's theme (measured in Chromium), so they do too, and there is no panel behind it. The MCP
  instructions list the colors, from the same source. Size: a width on the fence (` ```svg 400 `), else the SVG's `width`
  and `height`, else its `viewBox`, never wider than the note, always in proportion. SVG uploads are still refused
  as images.
- **Private files go through the app** (2026-12-02): files that must follow a reader's access, first of all the
  images the MCP server will generate with TAMS, are served by an app route that checks the session and the rules
  in `server/policies.ts` before streaming them. Since the public bucket shows everything in it, they need a second
  bucket with no public domain. **Reversed 2026-12-10** (user): TAMS renders go on the public bucket like uploads, so
  they can be sent to friends; their unlisted ULID addresses, unindexed and meaningless to people, are the privacy.
  No second bucket and no private file route until something needs one.
- **The editor is CodeMirror 6** (2026-12-03), chosen for features and feel, not size (bundle size does not matter
  to the user). It is what Obsidian's editor is built on; its decorations and widgets give live preview over the
  Markdown source, and its parser takes extensions, so each new syntax gets highlighting, completion and inline
  rendering in one place. A ProseMirror-style rich-text editor (TipTap, Milkdown) was set aside: the notes are
  Markdown rendered on the server, and a rich-text model would round-trip the text and need every custom syntax
  built twice. No Vim mode.
- **The editor's layout** (2026-12-03): like the note's page, the text on the left and the rail (portrait,
  properties, tags, where it lives, who reads it) on the right, above the text on narrow screens (2026-12-08, from
  testing on a phone; the page and History too); Write / Split / Preview over the text, Write by default
  (2026-12-08), remembered per browser. Live preview in Write is drawn in the browser (math by Temml, as on the server); the Preview pane is
  the server's rendering, so it stays the reference. Ctrl+S saves.
- **The editor's bar sticks, with an Insert menu** (2026-12-03): the view, Insert, Image, Cancel and Save in one
  bar under the app's, so saving never needs scrolling up. Insert is a menu of templates (callouts, columns, tabs,
  infobox, aside, math, a table) that wrap the selected lines; a `popover`, so the browser handles closing it. No
  keyboard shortcuts for now: the user is wary of how they would feel, and will think about it.
- **Queries are a Dataview subset** (2026-12-03), the user's choice, so simple Obsidian queries work as written:
  `list` (the default), `table` or `cards` with fields, then `from`, `where`, `sort`, `limit` in any order;
  Dataview's `file.name`, `file.tags`, `file.ctime`, `file.mtime` work. What the app knows of a note is only under
  `file.` (`file.title`, `file.tags`, `file.createdAt`, `file.updatedAt`, `file.parent`, `file.owner`); a bare name
  is always a property (2026-12-03, the user's call: an NPC's `Title: Duke` was hidden by the built-in `title`).
  As in Dataview. `file.owner` is who created the note (`notes.created_by`, kept through the trash, since
  compacting the history drops the first version); "owner" over "author" to match the app's words. One difference: `from [[Note]]` means the
  notes inside that note (the tree), where Dataview means the notes linking to it. Properties stay text, compared
  by what they look like (numbers, dates, else text ignoring case), so no typed properties are needed. They run on
  the server, per reader, through `notesVisibleTo`. Cards show the portrait, scaled to a strip (the user asked for
  it). A sandboxed scripting layer (QuickJS-ng or similar, like DataviewJS) is the user's idea for later.
  Partial matches use SQL's `like` (`%`, `_`), the user's choice over Dataview's `startswith()` / `endswith()`:
  one operator for both ends. No `ilike`: text already ignores case everywhere.
- **Queries compute** (2026-12-08, the user's choice of the first step, after comparing with their Dataview lab):
  wherever a field went (the output's values, `where`, `sort`) goes an expression: arithmetic, Dataview's
  functions (`startswith()` and `endswith()` among them now, beside `like`, so Dataview queries keep working),
  fields of the note a property names (`Owner.Faction`, a link or a plain title), and `this`, the note the query is
  in. `this` is how a query takes a setting; named values inside a query are left to the scripting layer. What
  cannot be computed is empty, never a mistake. Left for later: `group by` and `flatten`, inline values in the
  text, dates (`date(today)` would make a page change at midnight with no note changing). Regular expressions are
  left out: a pattern from a note runs on the server, and one slow one would block it. The layers (parse, load,
  execute to rows of cells, show as HTML) stand apart so an `evaluate(space, query)` MCP tool can reuse them.
  Maths beyond Dataview's (2026-12-09, the user's call, taken from their dv-widgets Obsidian plugin): `sqrt`, `pow`,
  `exp`, `ln`, `log`, `log10`, trigonometry in radians, `pi()`. What has no real answer (`sqrt(-1)`, `ln(0)`) is
  empty like the rest, not NaN.
- **Vars instead of scripting** (2026-12-09, the user's call): no sandboxed JavaScript. A sandbox safe enough for
  anyone's code on the droplet is a project of its own, and the user's dv-widgets plugin already gave them what
  they wanted from scripting (named values, pure functions, exporting) without one. So the query language grew
  those, and stays the sandbox: no loops, no I/O, cycles refused, a budget of steps, a depth and a text length
  (the numbers in `apps/numsgilco/CLAUDE.md`). The shape, each the user's choice or agreed with them:
    - **Vars blocks** (` ```vars `) in the body, not computed properties in the rail: properties stay the only stored state
      (the widgets to come write them). One definition per line, `name = expr` or `name(a, b) = expr`.
    - **A value reads like a property**, with no `widget()` as the plugin needed (Dataview owned its language).
      A name cannot also be a property of its note, so the two never compete; saving refuses it.
    - **Computed in its own note** (the plugin's rule): `Owner.Speed` is Snik's Speed as Snik computes it. A
      function's body sees its arguments and its note only, so any note is a library: `[[Physics]].drag(v)` from
      anywhere (over the plugin's `call("drag", [[Physics]], v)`), `drag(v)` in its own note.
    - **A mistake refuses the save** (like a bad property name) rather than showing on the page as a query's does,
      and so does a call to a function of the same note that does not exist; calls into other notes give nothing
      when wrong, being known only when they run.
    - **`= expression` in backticks** shows a value in the text: Dataview's inline syntax, so it reads the same in
      Obsidian.
    - **Failures** (cycles, limits) give nothing, as everywhere in queries.
    - **A vars block shows nothing** (2026-12-09, the user's call, correcting a table of names, formulas and values
      that showed "function" for each function): it is code. A value shows where something asks for it, `= value`
      in the text or a query; `render_note` leaves the block out too. Only when a value in it fails (a cycle, a
      limit) does the block's place show a box saying which and why (the user's call too), as nothing else on the
      page would.
- **Widgets** (2026-12-09, the user's calls, after weighing a server round trip): knobs and the like are for people
  only (the MCP never sees them), and they compute **in the browser**: a drag can update what follows it, and a
  hostile note costs its own reader's tab, not the droplet. One evaluator, shared (`app/markdown/compute/`), in the
  core bundle; the server still renders every page first with it. To keep what the browser loads small, a note's
  vars live in their own column (`notes.vars`), so neither side reads bodies to know a note's values.
    - **Recomputing** while dragging is throttled to every 200 ms, plus once on release, to be polite to the
      reader's CPU.
    - **Readers may move controls** to try values; only editors save, through a Save bar (never a write per
      change: every save is a full version in History). A save writes only the note that is open.
    - **Overrides live in memory** for the tab (`sessionStorage` is in TODO, to revisit).
    - **Blocks are `key: value` lines**, YAML-like, which a model writes as reliably as people do; parsed by the
      app rather than as YAML, so `max: [[Snik]].MaxLoad` needs no quotes. Fields that are values are expressions.
    - **`render_note` leaves meters, plots and controls out**: they are for people.
    - **Phases**: 0, vars in their column and the evaluator shared; 1, outputs that need no browser code (`bars` and
      a read-only `kanban` query output, ` ```meter `, ` ```plot `), styled by the design system's
      recipes; 2, controls; 3, editing other notes from a table or a kanban, **dropped** (2026-12-09, the user's
      call): nothing saves a note that is not open, so a table or a kanban never writes the notes it lists. To
      change Bram, open Bram.
    - **Drawn in the design system** (the user asked for it to be consistent): `meter` grew a label, a value and a
      status; `barList`, `chart` and `kanban` are new recipes, on `/styleguide`. They follow the dataviz rules
      (thin marks, hairline solid grid, text in text colors, a level shown with an icon and a word, a table view)
      except where the system decides: bars are square, as every corner is, rather than rounded at the tip. A plot
      is an SVG stretched to its column for the grid and the line, with every text in HTML around it, so labels
      keep their size on a phone.
    - **Controls** (phase 2, built 2026-12-09): a ` ```controls ` block of sliders, knobs, numbers, toggles and
      selects, each bound to one property of its own note. The page gets no Markdown: the server marks each
      computed part with its kind and source, and the browser recomputes those with the reader's visible notes
      (`notes.context`, properties and vars only). **No source that names a note hidden from the reader reaches
      the page** (the user asked for permissions to be checked): such a part is not marked and keeps the server's
      rendering, even though `read_file` shows readers unlabelled links' titles. Save writes only the open note,
      only properties its controls set, against the version shown, as an ordinary saved version. A toggle writes
      `true`/`false`, so the text `false` now counts as false in conditions. Tried values outlive leaving the note
      (memory, per note) but not a reload. The evaluator ships with the note page (a static import), so a page
      with controls fetches no code when they are first moved.
- **The owner can delete a whole space, and only a person can** (2026-12-08, the user's call): everything goes at
  once, history, trash and stored files included, behind a loud confirmation (what goes, counted; the space's name
  typed exactly; the server checks the name again). It is a plain route, not a procedure, so no MCP client can
  reach it however procedures are exposed later: it reads the browser's session cookie only. The file tools
  already refused to delete a space's folder.
- **Property names are letters and digits** (2026-12-08, the user's call): a letter, then letters and digits;
  saving refuses any other, with the name in the message, rather than converting it. In a query a name is then
  always one word, so `Gold-Weight` is a subtraction, never a property called so. camelCase and PascalCase both
  pass, so the only name in use on numsgil.co then (`Status`) needed no migration.
- **The router keeps scroll positions itself** (2026-12-03): the browser's restoration scrolls on popstate, before
  a lazy route and its loader have rendered, so going back landed at the top. The router takes it over (manual
  restoration, a key per history entry, positions in sessionStorage) and retries until the page has grown enough,
  giving way as soon as the reader scrolls. New navigations still start at the top.
- **Notes have a history, a trash, and refuse lost saves** (2026-12-03), as the user decided:
    - Every save is a full copy in `note_versions` (small text: no diffs stored). Everything is kept; a per-note
      "Compact history" forgets all but the current version. Restoring a version saves it as a new one.
    - Readers never see history, whatever the note's visibility: old versions can hold what was cut on purpose.
    - Deleting moves a note to a trash for 30 days, emptied by the daily job. A separate `note_trash` table, not a
      "deleted" flag on notes, so no existing query had to learn to skip deleted rows.
    - A save names the version it started from; another save since is a CONFLICT, and the editor shows what saving
      over it would change, with "save mine over theirs", "open theirs" and "keep editing". A rename rewriting
      other notes' links counts as a version of each, so it conflicts too instead of being silently undone.
    - Images used only by old versions or trashed notes are kept by the upload sweep until compacted or purged.
- **Notes take the whole width** (2026-12-03): a note's text fills what the sidebar and the rail leave, instead of
  stopping at a reading width with an empty band before the rail. The user's choice, for desktop; constructs lay
  out on the note's own width, so they use the room.
- **Markdown extensions share one generic syntax** (2026-12-03), so a new construct is a new file, never a parser
  change (the user asked for it to be extensible): `:::name args` containers (Markdown inside; more colons nest,
  as in markdown-it-container), Obsidian callouts (`> [!type]±`, Obsidian's types and aliases), and named fences
  for raw content (queries). One parser (`app/markdown/blocks.ts`) serves the server and the editor. Unknown
  names render as a plain box rather than as text, so a construct can be written before it exists. Tabs are radio
  buttons and CSS, and folded callouts `<details>`: rendered notes run no script. First constructs: callouts,
  columns, tabs, infobox, aside.

## MCP: the official SDK (2026-12-04)

The MCP transport uses the official SDK (`@modelcontextprotocol/server`) rather than a hand-written protocol
layer, as the user decided: one more dependency, but one less thing to get right, since the user's current MCP server
runs on it and works with claude.ai. It already speaks protocol 2026-07-28, which is what every Anthropic client sends
(see `docs/mcp-clients.md` for what was logged). Written by hand, it would have been a few hundred lines, but
every protocol revision would be ours to follow.

## Zod for input schemas (2026-12-04)

Procedures validate their input with zod 4 rather than valibot, as the user decided, for MCP. Tools need JSON
Schema, and a spike (SDK 2.4.0, `notes.update`'s schemas) settled it:

- **Zod needs nothing.** The SDK takes a zod schema as it is; `z.toJSONSchema` handles `.trim()`, and a
  `.transform()` with `io: "input"`, the side a tool describes.
- **Valibot needed workarounds.** `@valibot/to-json-schema` throws on `v.trim()` unless told to ignore it, needs
  `typeMode: "input"` (marked beta), and `toStandardJsonSchema()` takes no options, so it took a wrapper of our own.
- **The SDK is built around zod** (its docs, examples and tests) and installs it whatever we pass it.
- Valibot's advantage, its size in the browser, did not apply: every schema is server-side.

The framework still accepts any Standard Schema; only the apps and the docs changed. Both libraries throw on fields
JSON Schema cannot express (dates), so that stays something to test.

## MCP: our own OAuth authorization server (2026-12-04)

The MCP endpoint's OAuth 2.1 authorization server is written in the framework, as the user decided, rather than a
library or an external identity provider. SDK v2 dropped its authorization server (frozen, Express-based, in
`@modelcontextprotocol/server-legacy`) and points to a dedicated provider; but users, passwords, sessions, the attempt
limiter and the origin check are already the framework's, and a library or provider would add a second idea of who
the user is. The user's previous MCP server shows the size (about 470 lines) and that claude.ai accepts it. Discord
login, built after, is also ours: there the app is an OAuth client, and both end in the same sessions. What is still
open is in `TODO.md`, "MCP".

## The OAuth server's design (2026-12-04)

Built after a spike (`.spike-oauth/`) with Claude Code 2.1.336 against a throwaway server. The user chose the first
four; the rest follow from the spike and Claude's connector docs.

- **The framework owns the auth migrations** (user's choice). `users`, `passwords`, `sessions` and `oauth_tokens`
  are `packages/framework/db/migrations/`, applied before the app's and recorded as `framework/<file>`, so an app's
  first migration can reference `users`. `0001_auth.sql` uses `if not exists`, so databases that already had the
  tables from the apps' own migrations take it without harm. The apps' auth migrations were deleted, and the
  testbed's `0003_owners_and_roles.sql` lost its `role` column add (now in the framework's): an edit to a migration
  that ran, allowed only because the testbed has no production database. numsgil.co's deleted `0001_create_auth.sql`
  stays recorded in its `_migrations`, which is harmless.
- **The consent page is the app's, the API the framework's** (user's choice): the page looks like the app, the
  checks stay in one place. `/oauth/authorize` sends the browser to `consentPage?request=<id>`; the page reads it and
  answers through `createOAuthConsent()`.
- **Client ID Metadata Documents only, no dynamic registration** (user's choice). Nothing stored, no secret; Claude
  Code used CIMD when offered. The fetch refuses private addresses and redirects, since anyone chooses its target;
  `trustedClients` is the real gate when wanted. The consent page names the document's host, not `client_name`.
- **One scope, `mcp`** (user's choice), plus `offline_access` listed so Claude asks for a refresh token. Refresh
  tokens are issued whether or not it is asked. Read and write scopes can come later through the 403 step-up.
- **A grant is a `sessions` row of kind `oauth`**, so it ends like a session (30 days unused, a password change,
  `revokeGrant`). Cookies only read kind `browser`, and a grant's row id derives from no token, so neither credential
  works as the other. A browser logout does not end grants (they are other devices' sessions, as it were).
- **Opaque tokens, hashed**, not signed ones: revoking takes effect at once, and the database lookup is the same one a
  cookie costs. Access tokens last an hour. Refresh tokens rotate; a spent one is kept a day, and its return ends the
  grant (no grace period: the spike saw no racing refreshes). Codes (60 s, single attempt) and pending consents
  (10 min) are kept in memory.
- **Our own `authenticate`, not the SDK's resource-server helpers**: the check is one query, the same lookup a
  cookie costs, and its 401 is ours to shape.

## MCP: notes as files (2026-12-04)

numsgil.co's MCP tools are filesystem tools, as standard as possible, so a model uses them without being taught
(user's call). Note titles are already unique in their space regardless of case (`notes_title_key`), which makes
this fit without slugs.

- **Names and parameters are the user's current server's**, which follow the reference filesystem server and work
  with claude.ai: `directory_tree`, `list_directory`, `read_file`, `read_multiple_files`, `search_files`,
  `write_file`, `edit_file` (`edits: [{ oldText, newText }]`), `move_file`, `delete_file`. Extra tools (full-text
  search, the query language) get names of their own; the standard ones keep their standard behavior.
  `create_directory` is left out: there are no empty folders.
- **The query language as tools** (2026-12-08, the user's call, names and formats included): `render_note(path)`
  is a note's Markdown with each ```query block replaced by its results, as on the note's page (Markdown, not HTML:
  half the size, and a model reads it as easily; the query as written was shown too at first, and the user had it
  left out: `read_file` has it); `query_notes(path, query)` runs a query where `path` is a space, or a note it then
  reads as `this`. Results are Markdown tables led by each note's file path, so a model can `read_file` any row; at
  most 200 rows, the rest counted. List, table and cards all come out as the same table.
- **A note is `/<space>/<parents...>/<title>.md`**, the title as it is. A note with children is also a folder next
  to it (`Start here.md` and `Start here/`), the "folder note" convention. A renamed note has a new path, like a
  renamed file; `move_file` renames and moves. Since a title is unique in its space, a path is found by its file
  name even when its folders are wrong.
- **Titles cannot contain `/` or `\`** (user's call), like `[ ] | #` already: they would break paths. Nor `:`
  (user's call, 2026-12-08, no live title had one): a link with a colon names the rules.
- **Links to the rules** (2026-12-08, the user's call): `[[spell:Fireball]]` and `[[feat:Power Attack]]` link to
  an entry's page, `![[spell:Fireball]]` shows the entry in the note (Obsidian's embed syntax), rules only: embeds
  of notes were left for later as the bigger feature. Spells and feats only, the kinds with pages. An entry is
  found by its codex key or its name (my choice: the user's pipeline makes keys that are not the name slugified,
  so a slug of what was typed would miss `Abadar's Truthtelling`). `render_note` shows an embed's text.
- **Tags, properties and visibility are YAML front matter** above the body, in `read_file` and `write_file` (user's
  call). Who a note is shared with stays in the app's UI.
- **Writing under a missing parent creates it**, as an empty note (user's call), like `mkdir -p`. Writing to an
  existing note changes its text and front matter only: it stays where it is whatever folders the path names, and
  `move_file` is what moves. Without front matter, a write keeps the note's visibility, tags and properties.
- **Space names cannot contain `/` or `\` either**, for the same reason. Two of a user's spaces with one name are
  folders `Name (<id>)`.
- **Readers get the Markdown too**, through `read_file` (the app only sends them HTML): links to notes they cannot
  see become plain text, their label when they have one, so the source tells them no more than the page does.
- **`edit_file` needs each `oldText` exactly once** in the file (front matter included), and says how many times it
  was found otherwise, rather than replacing the first: a model then adds context, as with Claude Code's own edit.
  Its answer is a unified diff.
- **`delete_file` moves a note to the trash**, which its description says.
- **The tools are procedures** (a folder of their own under `(authed)/`), calling the same stores as the app: the
  middleware and `server/policies.ts` apply unchanged, a tool sees only what the user sees, and each tool is also an
  HTTP call, which the tests use to prove the rules and the logic without an MCP client (user's call).

## MCP: procedures as tools (2026-12-04)

How the framework serves procedures over MCP (`createMcpServer`, `packages/framework/mcp/server.ts`). The user asked
for the transport; these choices are mine, built and tested in both apps, and open to change.

- **A procedure opts in with a `tool` option** (`description`, and `name`, `title`, `annotations`, `text` if needed)
  next to its handler, rather than a list of tools elsewhere: what the model is told sits beside what the code does.
  The name defaults to the procedure's own, the file's name.
- **Every call goes through the same core as HTTP and the WebSocket** (`runProcedure`): middleware, validation,
  handler, and a mutation's invalidations, published through the RPC server so open pages refresh. Middleware sees
  `transport: "mcp"`. The SDK gets a low-level `Server` (not `McpServer`): it never validates arguments, so a
  procedure's schema runs once and a refused caller learns nothing about the input first, as on the other transports.
- **Served with `createMcpHandler`**, the SDK's own entry, which answers protocol 2026-07-28 (what Claude's clients
  send) and falls back to stateless 2025-era serving. A first version wired the 2025 transport by hand, and only
  worked because the SDK client's default is the 2025 handshake; the tests now pin 2026-07-28 and check 2025 once.
- **Errors**: an `RpcError` (refused, not found, invalid input with each field) is a tool result with `isError` and
  its message, which the model reads; anything else is "Internal error" in production and logged. An unknown tool is
  a protocol error. Authentication stays before the SDK: its 401 is what starts a client's sign-in.
- **Annotations come from the kind**: a query is `readOnlyHint`, a mutation not. `openWorldHint` defaults to false,
  since a procedure works on the app's own data; `destructiveHint` and `idempotentHint` are the procedure's to say.
- **The result is text**: `tool.text(result)`, else a string as it is or JSON. numsgil.co's tools return `{ text }`.
- **Setup mistakes fail at startup** (two tools with one name, an input that is not an object or has no JSON
  Schema), so every test that starts a server checks them.
- **Tests skip the sign-in**: `grantAccessToken` (`/testing`) creates a real grant, and the SDK's client calls the
  tools. The OAuth tests keep covering the sign-in itself.

## Pathfinder rules (2026-12-04)

The rules come from the user's old app, a Cloudflare Worker reading the droplet's Postgres. The user chose to keep its
data and seed and port its API; the interface is redone on the design system.

- **`data/codex.json` is copied as is** (the Archive of Nethys scrape, from the user's own pipeline) and stays the
  source: the tables are derived from it by `bun run import-rules`, never edited by hand or by a migration.
- **The Worker's schema and seed logic, ported** (migration 0008, `server/rules/rows.ts`): same tables and columns,
  same handling of the scrape's quirks (list-entry notes, bloodrager bloodlines, class levels for bloodlines and the
  like, feat prerequisite edges). Drizzle gives way to SQL and `Bun.SQL`.
- **Ids are codex keys** (user, 2026-12-04), where the Worker made fresh ULIDs on each seed and truncated every
  table, spellbooks included. The import upserts by key, rewrites only rows that changed, rebuilds the links between
  entries, and deletes entries gone from the codex: notes and spellbooks can point at a rule and survive a re-import.
- **Rules are public** (user): anyone can browse spells and feats, as on the Worker; characters need an account.
- **The Worker's spellbooks are imported once** (user), matched to numsgil.co users by Discord id
  (`bun run import-spellbooks`, 2026-12-05). Characters keep their Worker ids, and rules are matched by name (spells
  by link first); what cannot be matched is left out and reported rather than failing the run.
- **The first imports on production are the user's**, at go-live: the rules ran on test databases only, the
  spellbooks on the user's own account into the dev database.

## numsgil.co's navigation: a scope in the bar, a palette (2026-12-04)

Spaces filled the sidebar (the list of spaces, then the open space's filter, tags and tree), and Pathfinder needed
room too. Options weighed with the user: stacking everything, a Notes/Pathfinder switch with one sidebar each, an
icon rail, Pathfinder as a "place" beside the spaces, a scope switcher in the bar, a command palette, two sites. The
user chose **the scope switcher with a command palette**:

- **The bar says where you are**: after the goblin, the open space's name, "Pathfinder" or "Spaces", which opens a
  menu of the caller's spaces, "All spaces" and Pathfinder. The sidebar only holds the area's own content: the open
  space's notes, the list of spaces on the home page, or Pathfinder's links.
- **Visitors never see Spaces** (user): no switcher, and their sidebar is Pathfinder's, since the rules are public.
- **Ctrl+K searches everything the caller may open** by name (`search` procedure: spaces, notes through
  `notesVisibleTo`, characters, spells, feats; six of each, exact and prefix matches first).
- **The bar's actions are icons** (user): search, the account (a menu with the name and Log out, or a log-in icon)
  and the theme. Icons come from `@lucide/solid` (user), Lucide's package for Solid 2.
- Pathfinder lives under `/pathfinder/`. Menu, palette and the icon button size are the design system's, so every
  app can use them.

## numsgil.co's flow audit (2026-12-06)

A UI/UX pass over every page with the user, for flow and fewer clicks; the look, colors, fonts and motion stay.

- **Ctrl+S saves and stays in the editor** (user); the Save button saves and closes. A "Saved 14:05" note in the
  bar says it worked.
- **New and edit are one page** (user): `/spaces/<id>/edit/new`, and a first Ctrl+S changes the address to the
  note's own without rebuilding the editor (`navigate(..., { replace: true })`). The old `/spaces/<id>/new` is gone;
  links to missing notes point at `edit/new?title=`.
- **Unsaved changes are asked about before leaving**: a router-level `beforeLeave` (new in the framework, since no
  in-app navigation could be stopped before) and `beforeunload` for the tab.
- **A note's page keeps Edit and New child note in view; Pin, History and Delete go in a "⋯" menu** (user). Delete
  is there as well as in the editor, and returns to the parent note. Pin and History cost one more click.
- **Deleting asks with the browser's `confirm()` for now** (user); undo through a toast is for later (`TODO.md`).
  Done 2026-12-10: deleting a note no longer asks (the editor still does when there are unsaved changes, which Undo
  cannot bring back); a toast offers Undo. **Undo is a whole undo** (user): the trash remembers the note's children
  (`note_trash.children`), and restoring it, by Undo or from the trash page, puts back under it those still at the
  top, unless one has become its ancestor since.
- **Toasts are the design system's** (`toast()`, `<Toaster />`): a `popover` kept open, so they sit in the top
  layer, and a live region. Above a modal opened before them they show, but cannot be clicked until it closes (the
  modal makes the rest of the page inert).
- **Still no keyboard shortcuts** beyond Ctrl+S and Ctrl+K (user).
- Smaller changes: History and Trash in the breadcrumb; New note hidden while editing; focus on the title of a new
  note, else the text; tags on a note's page filter the sidebar (Escape in the filter clears it); the palette opens
  on suggestions; the filters that are on show beside the list.
- Second round (user's nitpicks): the open note's branch unrolls in the sidebar; Split shows raw Markdown beside
  the Preview (live preview stays in Write); the scope menu lists Pathfinder, then the spaces; the nine schools
  get nine colors, with colors outside the design system where its four tones run out (user: fine there), and
  feat types a color per family; the home page shows the Pathfinder cards to everyone, Spaces below for members.
- **A space is created in a dialog** (user), from "Create a space" beside the home page's heading or the green "+"
  beside Spaces in the scope menu; no form card among the spaces.
- **The spell level filter's logic stays** (user, a long-time player): with a class, that class's level; without,
  any list's, as Archives of Nethys does. Its control is the user's grid, in the Filters panel: "Cantrips / Orisons
  (0)" across a row, then 1 to 9 three to a row, chips big enough to tap at the table. "Knacks" left out: nobody
  says it.
- **Words for the tree** (user): a note's notes are its "children" (the card's count, the rail's heading, "New
  child note"), and the editor's place field is "Parent". History's tabs are Changes, Compare and Preview.

## The public origin is the framework's: PUBLIC_ORIGIN (2026-12-07)

Logging out of numsgil.co failed in production with "Cross-origin request refused": behind nginx the server sees
`http://`, and `server.ts` passed the public origin to the RPC server, OAuth and uploads but not to
`createAuthRoutes`. The user asked for the framework to take it once. Every origin check (`createOriginCheck`, so the
RPC server, the auth routes, the OAuth consent and an app's own routes) now allows `PUBLIC_ORIGIN`, and
`createDiscordLogin` and `createOAuthServer` default their `origin` to it. An app passes nothing; a new route that
checks the origin gets it without being told. The variable is read when each piece is created (tests set it around
`startServer`), and anything but an origin alone throws, so a trailing slash fails at startup rather than as a 403.
`allowedOrigins` stays for other sites' pages, and `origin` on Discord and OAuth as an override.

## Long MCP calls: tasks first, polling as the fallback (2026-12-10)

Measured from claude.ai with a test tool (`docs/mcp-clients.md`, "Long calls"): a call is cut at about 230 s
whatever it sends, progress included, and a job tied to its request dies with it; claude.ai takes MCP tasks (the
2026 extension) and polls them past that limit without blocking the chat.

- **Both ways, tasks by default** (user): a long tool (TAMS rendering) is a task for a client that declares tasks,
  the more convenient for the person, who keeps chatting while it runs. A client that does not gets the hybrid:
  the call waits up to about 200 s (under the 230 s ceiling), then returns a job id that `get_job` waits on again.
- **The server owns the job** either way: it runs and saves the work whatever happens to the request, so a client
  hanging up loses nothing.
- **Tasks are durable, in the framework's own table** (user's choice over an app-implemented store): `mcp_tasks`,
  a framework migration like the auth tables, so every app gets them. A JSON `state` column holds what the handler
  saves to pick the work up again (the user's idea): after a restart, `resumeTasks` runs the same procedure with
  the same input and that state, as the task's owner restored from the grant (a revoked grant fails the task).
  A tool whose work must not run twice says `task: { resume: false }`, and its leftover tasks fail.
- **In the framework**: `tool.task` and `createMcpServer({ tasks })`, on the SDK's `createMcpHandler` (no fork;
  the SDK has no runtime for the extension, but lets a server return the task and serve its methods). `/mcp`
  turns off Bun's 10 s idle timeout per request, which had cut a streamed answer between two progress reports.

## Image generation and the Gallery (2026-12-10)

The user's previous MCP server (md-mcp) rendered through Tensor.Art (TAMS) and saved each render as a note. Here
(the user's plan, settled question by question):

- **Calls, not notes**: a `generations` row per call (its user, the OAuth client's host, prompt, model and
  settings), with its renders in `generation_images`. Deleting a render keeps its call; deleting a call deletes its
  renders. A call that fails is deleted, its reason only in the tool's answer (`get_job` remembers it an hour).
- **`generate` is an MCP task** (`tool.task`), else waits 200 s and answers with the call's id for `get_job`. The
  server follows each job to its end whatever the request does, and a restart follows the calls left working
  (those TAMS had); a resumed task waits on the call it saved (`saveState`) rather than paying twice. Tests use a
  fake TAMS: the real one is never called from tests (no TAMS without `tams` in tests, like storage).
- **On the public bucket** as `renders/<ulid>.png` (no user id in the address: two shared links do not tell they are
  one person's), with a WebP thumbnail at most 512 px (`renders/<ulid>.thumb.webp`), both made with `Bun.Image`.
  The model sees a 1024 px JPEG of each, as image blocks (`tool.content`, a framework option: text and images).
- **Deleting is for people only**: `renders.remove` and `renders.removeCall` have no `tool`, and ask first (a
  dialog; the files go for good, there is no trash). The tools are `generate`, `get_job`, `list_renders`.
- **The Gallery** is a third area (`/gallery`, in the scope menu after Pathfinder; "All spaces" left that menu): a
  flat grid of thumbnails, newest first, filtered by client (host) or month from the sidebar (in the address). A
  click opens the lightbox on the original; its ⓘ panel shows the prompt and settings, Copy prompt and the deletes.
  It opens on claude.ai's renders (user, 2026-12-10: imported OpenWebUI renders are not ones to show by surprise);
  "All clients" is `?client=*`, and a month keeps the client. The grid loads 60 calls at a time as it scrolls, each
  page once (user, after a growing live query was found to download everything again at each step): only calls
  made since the first page are live; deletes made in the page leave the grid on the spot. The list carries no
  prompts (an 80-character title for alt text); the ⓘ panel fetches its call (`renders.getCall`).
- **The Lightbox** is the design system's (`Lightbox`): a full-screen modal `<dialog>` (Android's Back closes it, no
  history entry), arrows, keys and swipes, pinch zoom off while open (`touch-action: none`, and Safari's gesture
  events), the info panel beside the picture or under it on phones; a tap beside the picture closes it.
- **Notes show a render by its own id** (one image, not its call): `![[render:<id>]]` is its thumbnail, a figure
  alone in its paragraph, inline elsewhere; `[[render:<id>|text]]` a link. A click opens the lightbox over the
  note's renders, without the info panel (readers never see prompts). Only renders made by the space's owner
  show; anything else, or a deleted one, is a muted "Render unavailable" box that does not say why, and the note's
  text is never changed. `render_note` gives them as Markdown images.
- **The old notes' render links are rewritten in the vault, then copied by hand** (user, 2026-12-11: the vault is
  a git repository, and going through Claude costs too much on big notes). Links stay links and embeds stay
  embeds; an embed's width (`|300`) goes, notes have no size. In a table, `[[target\|label]]` (Obsidian's escaped
  bar) is a labelled link, renders and notes alike: Bun.markdown already read it so, and the app's own passes
  over the source (render embeds, renames, hidden links, the editor's live preview) now do too.
- **Default checkpoint** `1058816613198859946` (`TAMS_DEFAULT_MODEL` overrides it).
- **`list_renders` is short; `get_render` has the rest** (user, same day). A listing is one line per call (id,
  day, the prompt's first 100 characters, its renders' ids), at most 50, paged with `before` (a call id: ULIDs
  sort by time), so it does not eat the model's context. `get_render(id)` gives one render's full prompt and
  settings and the picture at 1568 px on a side (about what the model sees of one image; larger is scaled down
  before it looks); `tiles: "2x2" | "3x3"` cuts it into that grid instead, each piece up to 1568 px, to see detail.
  The Gallery keeps its own `renders.list` (no tool, pages of 60).
- **Tiles are cut by hand** (`server/renders/png.ts`): Bun.Image has no crop, so the PNG's pixels are read
  (`Bun.inflateSync`, the user's choice over `node:zlib`), cut, and written back for Bun.Image to encode.
  `Bun.deflateSync` ignores `windowBits` in Bun 1.4.5 (raw deflate always, measured), so the zlib header and
  Adler-32 (`Bun.hash.adler32`) are added by hand.

## numsgil.co as a PWA (2026-12-10)

- **Installable, never offline** (user): the app is live over its WebSocket, and offline copies of notes go against
  every decision so far. The service worker keeps the app itself, never data: pages from the network, and the kept
  HTML when the network fails or nginx answers 502 to 504 (user: the app's frame with a message beats the
  browser's offline page); built files (hashed names) cache first, so an old tab still finds its chunks after a
  deploy. Procedures, uploads and the CDN go untouched. Chrome reports the app installable without a service
  worker (checked); it is there for the failure page and the chunks.
- **The manifest is a server route** (`server/pwa.ts`), linked from `main.tsx`: Bun's HTML bundler resolves a
  `<link>` to it as a file and fails, and a bundled manifest would keep icon paths it does not rewrite. Its icons
  are imported by the server and served through the framework's `importedFile`.
- **Offline and down are told apart** (user): when the socket drops, `/api/health` answering 502 to 504 means the
  server is down; no answer, but one from the CDN's `health.txt` (Cloudflare, not the droplet; no third party),
  means the droplet is unreachable; neither means offline. The server puts `health.txt` on the bucket at startup and
  tells pages where it is (`/api/health`'s `probe`). Both down at once reads as offline: accepted. Nothing shows
  for the first 2 s, so a deploy's restart or a login's reconnect passes unnoticed.
- **A new version is found on reconnect**, not by the service worker: a tab stays open across a deploy without a
  full load, and a deploy restarts the server, so the page compares its entry script with the one "/" names
  then, and offers to reload.
- **iOS is untested** (nobody around has one): an installed app there keeps its own cookies, so the Discord login,
  which leaves for discord.com, may sign in Safari rather than the app. On Android (Pixel 10) it works.
- **The maskable icon stays as it is** (user): the launcher crops the ear tips a little, which is fine.

## LLM chat in numsgil.co (2026-12-16, planned, not built)

To replace the user's OpenWebUI (over 10 GB on the droplet) with what they actually use: OpenAI-compatible
providers (Z.AI, Together.AI, DigitalOcean Inference), inference parameters per model and per project, projects
holding RP system prompts, and chats with regenerate and edit. Settled question by question:

- **Any user, their own keys** (user): each user saves providers (a name, a base URL, a key), with presets for the
  three above so only a key is pasted. Keys are encrypted in the database (AES-GCM, a server secret `CHAT_SECRET`
  from `.env`) and never sent back to the browser (only their last 4 characters). Chats, projects and providers are
  their owner's only: anyone else gets NOT_FOUND.
- **Base URLs: HTTPS, public addresses only** (user, over presets only or no check): the server fetches whatever
  address a user saved, so one resolving to a loopback, private or link-local address is refused, checked at
  each request (not only on save), so a DNS change cannot get around it.
- **One client, no SDK**: `fetch` to `{baseUrl}/chat/completions` with `stream: true` and a small SSE parser.
  Z.AI's `reasoning_content` deltas show as a collapsed thinking block.
- **Models are added by hand** (user): only models a user added show in chats, projects and the title-model
  picker; each is a row per provider (the same model on two providers is two rows), holding its parameters and
  its capabilities. A provider's `/models` (which reports no capabilities, and lists hundreds on Together) only
  fills the Add model dropdown, fetched when it opens and kept a few minutes; an id can also be typed, for models
  a provider serves without listing. A new model starts with vision and tools off. One the provider no longer lists
  keeps its row, marked so in the dialog.
- **Removing a model keeps it for its chats** (user): the row stays, inactive and out of the pickers. A chat on it
  shows a chip saying the model is no longer active, and continuing the chat asks for a new model first. Only at
  that moment (user): opening, reading and copying from an old chat shows the chip and nothing else, no modal or
  prompt; the picker opens when a turn is sent (a message, a regenerate, an edit that sends). A project whose
  default model was removed shows the same chip, and a new chat in it asks for a model the same way, on its first
  send. A removed title model leaves titles to the fallback (the first message's start), as when none is set.
- **Parameters layer** `model → project → chat`, each a partial object of known keys (temperature, top_p, top_k,
  min_p, max_tokens, penalties, stop, seed) plus an "extra body" passed as is for provider-specific keys. The UI
  shows the merged values and where each comes from.
- **A project is a system prompt** (user, over characters and personas as separate things): its text, and
  optionally a linked note that **replaces** the text when set (user). The note is read at each send through
  `notesVisibleTo` and given as `render_note` gives it (queries and `= values` computed, vars blocks left out; the
  user's choice over the raw body); a note gone or hidden falls back to the text, and the chat says so.
- **Messages are a tree**: `parent_id`, and the chat's `current_leaf`. Regenerate adds a sibling reply; editing one's
  own message adds a sibling and continues from it; editing a reply changes it in place; `‹ n/m ›` arrows switch
  siblings. The model gets the path from the root to the leaf. Each message keeps the model, parameters, usage and
  status (`streaming | awaiting_approval | done | error | stopped`) it was made with.
- **Generation is a server job, streamed over the socket** (user, over an SSE route per request and polling saved
  rows): `send` / `regenerate` write the rows, start the job and return; the job streams from the provider, pushes
  deltas on the chat's tag (`chat:<id>`) and saves the text about every second and at the end. Closing the tab
  loses nothing, and another device can watch. Stop aborts the job; a restart marks unfinished messages `stopped`
  and keeps their text (no resuming a stream). Live queries would have refetched the whole message at each chunk.
  The framework's `push(tag, data)` (built 2026-12-16) publishes on the tag's topic rather than to a socket group:
  a socket hears a chat's deltas only after its live query on the chat succeeded, so reading them takes the same
  rights as reading the chat, with no rule of their own.
- **An open chat keeps its outline live, and fetches each message once per version** (user, over refetching the
  whole chat at each change: a 300-turn RP chat with GLM's reasoning is 2 to 3 MB of JSON). `chats.outline` is the
  tree (ids, parents, status, a version bumped by every change to a message, about 30 KB at 300 messages);
  `chats.messages` gives bodies by id. A streamed delta carries its round, field and offset: a page whose copy is
  not at that offset fetches the body again.
- **A message shows as plain text while it streams**, then as the server's Markdown HTML once done: no Markdown
  parser in the browser bundle.
- **Images from tools go back by address**: a step keeps the renders' ids and addresses, and a model with vision
  gets each render's public URL as an image part. `get_render`'s tiles therefore do not reach a chat's model (it
  gets the whole render): a chat never stores pixels.
- **Titles are generated from the first turn** (user): once the first reply is done, a per-user "title model" (a
  provider and model) is asked for a title, with an optional prompt of the user's replacing the default one. Until
  then, or without a title model, or when it fails, the title is the first message's start. A title can be renamed
  by hand, which is then never replaced.
- **The pages** (user, 2026-12-16): Chat is an area of its own (the scope menu after the Gallery). There is no
  `/chat` page: Chat opens Providers and models, which heads the sidebar above a separator. Below it, a Projects
  heading with a "+" that opens a "New project" dialog (a new project opens on its settings), then each project as
  a group of its chats, newest first: a chevron folds it, its name opens its settings, a speech-bubble icon a new
  chat (the open chat's project open). In a chat, the head (title, model, menu) stays under the app's bar and the
  message box at the screen's bottom while the page scrolls (the window's scroll, so Back keeps the position);
  messages are a step smaller than a note's text (`md`, not `lg`). A project's note is picked with a searchable
  select (the design system's `Combobox`, user 2026-12-16): before typing it offers the 20 readable notes changed
  last, then those whose title holds the text; its first row is "no note".
  Settings are pages, not dialogs: `/chat/settings` (providers, models, the title model) and
  `/chat/projects/<id>` (prompt, note, model, parameters, tools). In the message box, Enter sends on a desktop
  (Shift+Enter for a new line) and is a new line on a touch screen, where the button sends; Ctrl or Cmd+Enter always
  sends. A reply's reasoning is open while the model thinks and folds once it writes. A chat exists from its first
  message (`/chat/new/<project>`).
- **Every chat is in a project** (user): no chat outside one.
- **Deleting a chat or a project asks, then it is gone** (user): no trash. A project's chats go with it, and its
  confirmation counts them; a prompt kept in a note stays with the note. Removing a provider deletes its stored
  key and leaves its models inactive (as removing a model does), so its chats stay readable.
- **Capabilities are set by hand per model**, since `/models` reports none: `vision`, `tools` (tool calls supported)
  and `send reasoning back` (below).
- **Reasoning is kept verbatim, per round, and sent back for models that want it** (user, a per-model flag, on for
  GLM): Z.AI's docs (checked 2026-12-16) say GLM thinks between tool calls, and from GLM-5.4 keeps earlier
  turns' reasoning (`clear_thinking: false`), which must come back unmodified and in order, or it degrades and
  misses the cache. Without the flag, reasoning is only shown (other providers may refuse the field; Together and
  DigitalOcean not checked).
- **The app's MCP tools, from the start** (user): only what `/mcp` serves, the notes' file tools and image
  generation, offered as OpenAI `tools` and called in process through the same core as `/mcp` (a framework export
  over `runProcedure` and the tools' JSON Schemas), as the chat's user, so middleware and `notesVisibleTo` apply.
  The job loops until the model answers without calling one, at most 20 rounds a turn (`MAX_ROUNDS`, picked when
  building). `generate` waits as it does outside an MCP task (200 s, then the call's id for `get_job`).
- **Tools are set per project only** (user, over `model → project → chat` and a chat narrowing them): each tool is
  off, on, or ask first, so an RP project has none and an image project has `generate` and reading on, writing on
  ask first. The model's `tools` flag is a ceiling: without it, no tools whatever the project says. Asking pauses
  the job with the message `awaiting_approval` until the user allows or refuses the call; nothing runs while it
  waits, so it survives a restart, and an answer continues the turn from its saved `steps`.
- **A turn's tool rounds are `steps` on its reply** (user, over a tree row per round): an ordered list of the
  model's rounds, each its reasoning, text, tool calls and their results (renders by id, never image data), turned
  back into `assistant` and `tool` messages in the same order when sent. The tree branches only between whole
  replies, and regenerate redoes the whole turn; branching from inside a turn is what separate rows would have
  allowed.
- **Vision changes what image tools answer, not whether they are offered**: with it, `generate` and `get_render`
  give images (as a user message's image parts, tool messages being text); without it, text with the renders' ids
  (enough for `![[render:<id>]]` in a note). A chat moved to a model without vision gets earlier images as a text
  placeholder.
- **No context trimming** (user): the models in use have 1M-token windows. A chat past one gets the provider's
  error. Every turn sends the whole chat again, so very long chats cost more per turn unless the provider caches.
- **No import from OpenWebUI** (user): prompts move into notes by hand.
- **Export: a chat's current branch as JSONL** (user, over the whole tree): one line per message, the system prompt
  first, in the OpenAI shape as sent (tool rounds unfolded), with each reply's model, parameters and time.
