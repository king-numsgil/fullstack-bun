# numsgil.co

The user's own app (their domain is numsgil.co): spaces of Markdown notes with `[[links]]`, math and per-note
sharing, an MCP server (`/mcp`) whose tools show the notes to Claude as files, and the Pathfinder rules with
characters' spellbooks, ported from the user's old Worker. Why it is shaped this way: `docs/decisions.md`, "The notes
app" and "Pathfinder rules"; what is left: `TODO.md`, "Notes app follow-ups" and "Pathfinder". It runs on the user's droplet
(`docs/deploy/`). Notes are
not only worldbuilding (also a game design document and physics research): keep names and features general.

## Where things are

`docs/`: references for the user, about using the app (not how it is built): `queries.md`, the query language.
Each one changes with what it describes. `docs/deploy/` is how it runs on the droplet (nginx, systemd, Postgres,
`deploy.sh`, the steps in its README): keep it in step with any new environment variable or route that needs
something of the proxy.

- `data/codex.json`: the Pathfinder 1E rules, scraped from Archive of Nethys by the user's own pipeline (outside this
  repo). The source of the rules tables: never edit or regenerate it here. `server/rules/` turns it into rows
  (`codex.ts` its shapes, `rows.ts` the old Worker's seed logic, `import.ts` the writing) and `bun run import-rules`
  (`scripts/import-rules.ts`, `--dry-run` to check without a database) writes them. Ids are codex keys
  (`spell:fireball`; lookups without one get `lookupKey()`, `class:wizard`), so a re-import updates rows in place and
  links to rules survive it. Rules tables are only written by the import; `tests/rules-import.test.ts` covers it.
  The old app (a Cloudflare Worker, Hono and React) is the reference for the procedures and pages still to port.
- `bun run import-spellbooks` (`scripts/import-spellbooks.ts`, logic in `server/rules/worker-import.ts`): the
  one-off copy of the Worker's spellbooks, after `import-rules`. It reads the Worker's database
  (`WORKER_DATABASE_URL`, else the Hyperdrive local connection string in `.env.local`), matches users by Discord
  id (creating those not here yet), and maps rules by name (spells by Archive of Nethys link first). Characters keep
  their ULIDs, so a rerun keeps what is here (`--replace` writes over it); `--dry-run`, `--discord <id>` for one
  account. What cannot be mapped is left out and reported. Tests: `tests/worker-import.test.ts`, on a stand-in
  Worker schema.
- `app/routes/api/rules/`: public procedures (no `(authed)`), thin over `server/rules/`: `lookups` (everything the
  filters offer, in one answer), `spells/search|get`, `feats/search|get`. Spell search (`spells.ts`) ORs the seven
  sources (class, domain, subdomain, bloodline, patron, mystery, discipline), each an `exists` with the chosen ids
  and levels inside it, and returns each spell's lowest matching level. Bloodlines, patrons, mysteries and
  disciplines store class levels: `levels.ts` converts in TypeScript, `SOURCE_TABLES` in SQL; keep both in step.
  Tests: `tests/rules.test.ts`, on the small codex in `tests/rules-codex.ts`.
- `app/routes/api/(authed)/characters/`: characters and spellbooks (migration 0009), over `server/rules/characters.ts`
  and `character-sources.ts`. A character is one casting class with slots the player enters, sources of any type (a
  subdomain keeps its domain), spells known and prepared slots. Owner only: everyone else gets NOT_FOUND. Mutations
  return the detail and invalidate `character:<id>` (and `characters:user:<id>` for the list). `granted` computes the
  spells sources give now, never stored. Spellbooks reference spells and classes without `on delete`, so an import
  that would remove one in use fails whole. Tests: `tests/characters.test.ts`.
- `server/policies.ts`: who sees and changes what. `notesVisibleTo` / `notesEditableBy` are SQL fragments on the
  `notes` table; `requireRole` throws NOT_FOUND for non-members and FORBIDDEN for a role too low. Every query that
  returns notes, links included, goes through `notesVisibleTo`.
- `server.ts` logs in through Discord only (`discordFromEnv()`: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and
  `DISCORD_USER_ID`, the admin, in `.env.local`) and is an OAuth server for MCP clients (`createOAuthServer`; the
  consent page is `app/routes/oauth/consent/`). `/mcp` serves the filesystem tools (`createMcpServer`, with
  `FS_INSTRUCTIONS`). Behind nginx, `PUBLIC_ORIGIN` is the public address for the Discord redirect,
  the OAuth URLs and every origin check (the framework reads it; tests set it around `startServer`), and `HOST=127.0.0.1` keeps the port off the internet.
- `server/fs/`: notes as files, for the MCP tools. `paths.ts` (a space is a folder, a note `<title>.md`, a note with
  children also a folder; found by file name, whatever the folders say), `frontmatter.ts` (visibility, tags and
  properties as YAML), `tools.ts` (the tools, through the notes store), `tool.ts` (`fsTool()`, each procedure's
  `tool` option, and `FS_INSTRUCTIONS`, what the model is told on connecting: keep it true to `paths.ts` and
  `frontmatter.ts`). The procedures are `app/routes/api/(authed)/fs/`, named like the reference filesystem server's
  tools, each field `.describe()`d for the model; `tests/fs.test.ts` covers them over HTTP, `tests/mcp.test.ts`
  over MCP. Their answers are `{ text }` for a model, and changes add the `spaceId` they touched. Writes check
  their fields as the editor does (`checked`, through `noteFields`; an `edit_file` dry run reports the refusal
  instead of throwing), and after saving, `write_file` and `edit_file` add what the note computes that went wrong
  (`computedProblems` in `queries.ts`: failed vars values, mistaken `= values` and queries, calls into other
  notes that missed, which `noticesOf` collects while evaluating).
  Two tools of our own beside them, in `queries.ts`: `render_note` (a note's Markdown, each ` ```query ` block
  replaced by its results and each `` `= value` `` by its value, as on its page; ` ```vars ` blocks are code and
  are left out; on the page they show only a box of the values that failed, if any)
  and `query_notes` (a query run in a space, or in a note read as `this`). Results are Markdown
  tables whose first column is each note's path (so `read_file` can follow), capped at `MAX_ROWS`; they reuse the
  query layers (load, `evaluateQuery`), never the HTML. Tests: `tests/fs-queries.test.ts`.
- `server/pwa.ts`: what makes the app installable, `/manifest.webmanifest` and its icons (the design system's
  `goblin-192`, `-512` and `-maskable-512`, served through `importedFile`). `app/main.tsx` adds the manifest's
  `<link>`: in `index.html`, Bun's bundler takes it for a file to bundle and fails. The `theme-color` meta in
  `index.html` is the bar's dark color; the design system's `theme.ts` keeps it in step with the theme. No offline
  use (`TODO.md`, "numsgil.co as a PWA"). `/sw.js` is `server/service-worker.ts`, one function sent as its own
  source (so it may use nothing outside itself), registered by `main.tsx` in production only: pages from the
  network with the kept HTML as the fallback, built files cache first, never data. `app/connection.ts` (started by
  `main.tsx`) toasts when the socket stays down, naming why (`connection-cause.ts`: the server down, the site
  unreachable while the CDN's `health.txt` answers, or offline; the server puts that file on the bucket at startup
  and `/api/health` names it), then "Connected again.", then a new version to reload. Tests: `tests/pwa.test.ts`,
  `tests/connection.test.ts`, and `production.test.ts` for the built icons, the worker and the reconnect (its last
  test stops the server and starts it again; in dev, the hot reload client reloads the page instead).
- **MCP tasks are on** (`server.ts`, `tasks`): a tool marked `tool.task` answers a client that declares tasks
  with one, owned by the grant's session and kept in `mcp_tasks`, each event logged as an `MCP_TASK` line.
  `startServer` resumes the tasks a previous process left working (a deploy), as their grant
  (`oauth.restoreSession`); the daily job deletes expired ones. `generate` is the one marked
  (`docs/decisions.md`, "Long MCP calls").
- `server/renders/`: image generation (`docs/decisions.md`, "Image generation and the Gallery"). `tams.ts` is
  Tensor.Art's API (`createTams()`, from `TAMS_API_KEY`; `startServer({ tams })`, none in tests unless given, which
  pass `tests/fake-tams.ts`'s); `jobs.ts` (`createRenders`, the context's `ctx.renders`) follows each call to its
  end and resumes those a restart left; `store.ts` the rows and the bucket's files; `images.ts` the PNG, the
  thumbnail, the model's preview and get_render's view and tiles (`Bun.Image`; `png.ts` reads, cuts and writes
  PNG pixels, since Bun.Image cannot crop); `answer.ts` what generate and get_job answer (`tool.content`);
  `embeds.ts` what a note's `![[render:<id>]]` shows (`renderShownIn` in `policies.ts`: the space owner's renders
  only), rendered by `server/markdown.ts`. Procedures in `app/routes/api/(authed)/renders/`: the four tools
  (`generate`, `get_job`, `get_render`, `list_renders`), and the Gallery's `list` (pages without prompts),
  `getCall` (the ⓘ panel's), `facets`, `remove`, `removeCall` (people only: never give those a `tool`). `bun run import-renders <folder>...`
  (`scripts/import-renders.ts`, logic in `old-import.ts`) is the one-off copy of md-mcp's render notes from the
  vault: ids and times from each note's `created:`, a rerun skips calls already there (by `tams_job_id`),
  `--dry-run`; tests: `tests/old-renders-import.test.ts`. `bun run convert-render-links <vault>` (`scripts/`,
  logic in `old-links.ts`) rewrites the vault's links to render files (`[[<job>-<n>.png|label]]`) into
  `[[render:<id>|label]]` in place, skipping `renders/` and `renders-oui/`, for the user to copy notes over (the
  vault is a git repository); tests: `tests/old-render-links.test.ts`. The context also
  carries `ctx.storage`. Pages: `app/routes/gallery/` (its filters in the address, `_parts/gallery-filter.ts`,
  claude.ai by default; the grid's pages are fetched once each, only calls made since the first page are live);
  `note-body.tsx` opens a note's renders in the design system's `Lightbox`. Tests: `tests/renders.test.ts`,
  `tests/gallery-browser.test.ts`.
- `server/chat/`: the LLM chat (`docs/decisions.md`, "LLM chat in numsgil.co"), every row its user's own.
  `provider.ts` speaks to OpenAI-compatible providers with plain `fetch` (the presets, `/models`, streamed
  `/chat/completions` read as server-sent events, `publicHostsOnly`: HTTPS and public addresses, checked at each
  request); `secrets.ts` seals keys (AES-GCM under `CHAT_SECRET`; the browser sees the last 4 characters);
  `params.ts` the parameters layered model → project → chat; `store.ts` the rows (migration 0013); `runtime.ts`
  the job that owns each reply: rounds of streaming (deltas pushed on `chatTag`, saved every second), tool calls
  through the framework's `createToolRunner` as the chat's user, a pause for approval (`awaiting_approval`, which
  survives a restart; a restart stops replies left streaming), then the title; `actions.ts` what the procedures
  in `app/routes/api/(authed)/chat/` do (never a `tool`); `services.ts` `ctx.chats`. The page keeps the outline
  live (`chats.outline`: ids, parents, status, version) and fetches a body (`chats.messages`) once per version,
  applying deltas whose `offset` matches its copy. Tests: `tests/chat.test.ts` against `tests/fake-provider.ts`
  (`startServer({ chat: { checkHost } })` lets it through on localhost); the real providers are never called.
  The tags are in `app/chat-tags.ts` (the browser needs them; `server/chat/tags.ts` re-exports them). Pages in
  `app/routes/chat/`: `settings/` (Chat's first page; there is no `/chat`), `projects/[projectId]/`,
  `new/[projectId]/` (a chat exists from its first message) and `[chatId]/`; the sidebar is `ChatLinks` in
  `app/routes/layout.tsx`, its "New project" dialog `app/routes/_parts/new-project.tsx`; `_parts/bodies.ts` keeps the bodies and applies deltas (a gap
  waits for a fetch, 500 ms later), `messages.tsx` draws them round by round, `composer.tsx` the message box,
  `params-editor.tsx` one level of parameters with the levels below as placeholders. Forms seed their fields with
  `untrack(() => props.x)`: a plain read of a pending live query while a component is built throws
  (`PENDING_ASYNC_UNTRACKED_READ`). Tests: `tests/chat-browser.test.ts`, and the chat pages in `production.test.ts`.
- `server/notes.ts`, `server/spaces.ts`: the stores the procedures in `app/routes/api/(authed)/` call.
- **Deleting a space** is the one destructive act with no procedure, on purpose: only people may do it, never an MCP
  client. `DELETE /delete-space/<id>` is a plain route in `server.ts` (like uploads: origin check, the session
  cookie, which an OAuth token never is), calling `spaces.remove` with the name the owner typed; every table goes
  by `on delete cascade` from `spaces`, and its stored files in the same transaction. The confirmation
  (`_parts/delete-space.tsx`, at the bottom of the space's front page) counts what goes (`spaces.deletion`, a read)
  and enables its button only on the exact name. Never give it a procedure or a `tool`. Tests:
  `tests/delete-space.test.ts`; `tests/mcp.test.ts` lists the exact tools.
- `server/markdown.ts`: the renderer (math swapped out, `Bun.markdown.html`, `HTMLRewriter` for links and address
  checks, Temml). In the app, readers get its HTML, never a note's Markdown; `read_file` gives them the Markdown with
  links to notes hidden from them turned to plain text (`hideLinks`).
- `server/storage.ts`: stored files behind one interface, `s3Storage()` (an S3 bucket, Cloudflare R2, whose keys
  `Bun.s3` reads from `.env`; public files open under `S3_PUBLIC_URL`, https://cdn.numsgil.co) or
  `folderStorage(dir)` (tests, under `.data/test-files/`, served at `/files/*`). `storageFromEnv()` picks: the bucket
  in dev and production, a folder whenever `NODE_ENV` is "test". On R2 the whole bucket is public through that
  domain: `put`'s `public` option changes nothing there.
- `server/files.ts`: uploads. `POST /uploads/<space id>` is a plain route in `server.ts`, not a procedure (the
  body is the raw file), so it checks the origin, the session and the role itself (`?images`: images only, for
  portraits). What a file is comes from its bytes: an image (10 MB), else text, a zip or bytes (50 MB), stored as
  `.txt`, `.zip`, `.bin` and always downloaded under its own name (Content-Disposition), so an HTML or SVG file
  never opens as a page. A text file up to 256 KB also keeps its text in `files.text`, for notes to show it.
  Uploads are public, their unlisted address being enough (the user's call); `files` rows keep each one's URL.
  `files.sweep` deletes uploads unused for a day, run daily by `server.ts` (not in tests). A new place that can
  hold a file (a column, another table) must be added to its "in use" query.
- `server/attachments.ts`, `server/highlight.ts`: how notes show non-image uploads and code. `![name](address)`
  alone on its line shows a text attachment as code (a zip or other file as a card), anywhere else it is a download
  link with its size. Code is colored on the server by Lezer's grammars (`tok-*` classes; the colors, Catppuccin Mocha and
  Latte, the user's choice, are in `_parts/code-theme.ts`); a language is a line in `highlight.ts`'s `PARSERS`.
- `server/render.ts`: `loadRenderData`, what a body needs from the database before `renderMarkdown` (synchronous)
  runs: its queries' results, the attachments it names and the rules entries it links to. Every caller of
  `renderMarkdown` uses it.
- **Links to the rules**: a link whose target has a `:` names the rules, never a note (titles cannot hold one):
  `[[spell:Fireball]]`, `[[feat:power-attack|PA]]` (`app/markdown/rules-links.ts`, shared with the editor; kinds
  are spells and feats, the two with pages). An entry is found by its codex key or its name, any case: keys are
  not the name slugified (`spell:abadars-truthtelling`). A link without a label shows the entry's name; an unknown
  entry or kind is plain text. `![[spell:Fireball]]` alone on its line (a callout's too) is the whole entry
  (`server/rules/links.ts` builds it as HTML, styled in `note-blocks.ts`, and as Markdown for `render_note`);
  inside a sentence it is a link. Embeds of notes (`![[Note]]`) do not exist. Links to the rules are not in
  `note_links` and are never hidden from readers (the rules are public). Tests: `tests/rules-links.test.ts`.
- `app/markdown/`: Markdown code shared by the server and the browser (no Bun or DOM APIs). `math.ts` finds the
  math; the renderer and the editor's live preview both use it, so they agree on what is math. `blocks.ts` is the
  generic block syntax every extension uses (`:::name` containers, Obsidian callouts, named fences);
  `callouts.ts` the callout types and tones; `constructs.ts` the names the editor suggests; `snippets.ts` the
  editor's Insert menu templates (each wraps a selection, and says what to select after inserting).
- **Markdown constructs** (`server/blocks/`): one file per construct, registered by name in `index.ts`.
  `renderMarkdown` swaps each block for a placeholder, renders the rest, then puts in each construct's HTML; a
  construct renders its content through `ctx.render`, so blocks nest and links and math work inside. Unknown
  `:::name` renders as a plain box. Adding one: "Adding to the notes" below.
- **Queries** (` ```query `, a Dataview subset; the language's reference, for the user, is `docs/queries.md`,
  **updated in the same commit as any change to the language, its matching or its outputs**). Layers, each usable
  alone (an `evaluate(space, query)` MCP tool is meant to reuse all but the HTML):
    - parse: `app/markdown/query.ts` (shared, the editor's completion too), the entry for `query/`: `ast.ts` (what a
      parsed query is; columns, `where` and `sort` are all `Expression`s), `tokens.ts`, `parse.ts`
      (`expressionParser` is shared by queries, vars and `parseExpression`), `fields.ts` (`file.` names, and
      `PROPERTY_NAME`, the rule `noteFields` enforces on save), `functions.ts` (names and arguments;
      `compute/implementations.ts` runs them, and a test keeps the two lists equal), `vars.ts` (` ```vars ` blocks:
      `parseVars`, `noteVars` for a body, `storedVars` for the column, `checkCalls`, and `varsProblems`, what saving
      refuses, in the editor and `noteFields` alike). `app/markdown/inline-values.ts` finds `` `= expression` `` code
      spans outside fences;
    - load: `server/query/load.ts`, the space's notes through `notesVisibleTo`, one read, never their bodies: a
      note's values come from `notes.vars` (each ` ```vars ` block's content, kept in step by `saveLinksAndShares`,
      which every body write calls), parsed into `QueryNote.vars`. Everything after is in memory, and shared;
    - execute, in `app/markdown/compute/` (shared: no Bun or DOM APIs, so the browser can recompute a page with the
      same code; the editor's import of `query.ts` does not pull it in): `evaluate.ts`, a `Query` over a
      `QueryContext` (the notes, and `this`) to a `QueryResult`, rows of text cells, and single values
      (`evaluateInNote`, `definedValue`); `values.ts` (what values are, how they compare), `note.ts` (`QueryNote`,
      `file.` values, properties written twice as lists), `sources.ts` (`from`), `implementations.ts`;
    - compute: `compute/outcomes.ts`, `computeBody(notes, self, body)`, everything a body computes (queries,
      `= values`, and the computed constructs in its `COMPUTED` registry, ` ```vars ` and the others) over one
      context; `evaluateQuery`, `evaluateValue`, `evaluateVars` (a mistake is an outcome, never a throw). On the
      server, `server/query/run.ts`'s `runBody` loads the notes and calls it (through `loadRenderData`, whose
      `QuerySelf` is `this`: the stored note, the editor's form in Preview, an old version in History; its vars come
      from the body being rendered);
    - show: `compute/outputs.ts`, the HTML of each output kind (`OUTPUTS`: list, table, cards, bars, kanban),
      `= values` and the vars table, used by `server/blocks/` and `renderPlain` (`server/markdown.ts`);
      `compute/html.ts`'s `escapeHtml` and `mistakeHtml`;
    - draw: `compute/meter.ts` and `compute/plot.ts`, the ` ```meter ` and ` ```plot ` constructs (settings, computing,
      HTML; `server/blocks/charts.ts` renders them), over `compute/settings.ts` (`key: value` lines, read by the app,
      not as YAML, so an expression needs no quotes). Their HTML, like bars and kanban, is the design system's
      recipes (`meter`, `chart`, `barList`, `kanban`, `dataTable`), called from `@/styled-system/recipes` in this
      shared code: Panda scans `app/`, so it emits the CSS of the calls it reads there. Write each variant's call
      out whole (`meter({ level: "mid" })`), never with a value from a variable. Their spacing in a note is in
      `_parts/note-blocks.ts`;
    - controls: `compute/controls.ts`, ` ```controls ` (settings, the controls' values read in the note, their HTML
      in the `controlPanel`, `slider`, `knob` and `toggleSwitch` recipes, rendered disabled), `controlledBy` (in
      `outcomes.ts`: what a body's controls may save) and `mergeProperties`. `compute/redraw.ts` turns any
      outcome into HTML (`blockHtml`, `queryHtml`; `server/blocks/computed.ts` and `query.ts` use it) and, on a
      page with controls, `markComputed` wraps each computed part with its kind and source for the browser.
      `server/markdown.ts` marks a part only when every note its source names is one the reader may see
      (`BodyOutcomes.titles`): a source never carries a hidden note's title. Unmarked parts keep the server's HTML.

    Queries never list the note they are in; results stay live because those procedures follow the space's tag.
    Properties are text: `<` and `>` compare two numbers, two dates or two texts, never a mix; arithmetic reads text
    that looks like a number as one. Nothing in a query throws at run time: what cannot be computed is null, an empty
    cell. No regular expressions: a pattern from a note would run on the server, where one slow pattern blocks it.

    **Vars are code anyone with edit rights writes and every reader runs**, on the server, with no sandbox: the
    language is the sandbox. Keep it so: no loops, no I/O, nothing that reaches beyond the context's notes. What
    keeps a note from running away is in `compute/evaluate.ts`: a value or function on the evaluation stack twice is a
    cycle (cached as a failure: it fails the same way wherever it is asked), `MAX_DEPTH`, `MAX_STEPS` per context
    (a note built to exhaust it costs about 160 ms per render, measured 2026-12-09) and `MAX_TEXT`. A new function
    that can grow a value (a list, a text) must stay under them. A value is computed once per context, per note
    object (`this` in Preview is not the stored note).

- The note editor (`app/routes/spaces/[spaceId]/_parts/`): `note-editor.tsx` (the form, laid out like the note's
  page, with a sticky bar: the view, Insert, Attach, Cancel and Save), `insert-menu.tsx` (a `popover`),
  `editor-rail.tsx`, `tag-input.tsx` and `places.ts` (the rail), `editor/` (CodeMirror 6: `markdown-editor.tsx` wraps it,
  `insert.ts` puts blocks on lines of their own,
  `live-preview.ts` draws math, images and `[[links]]` in place of their source when the cursor is elsewhere,
  `complete.ts` completes `[[` (after `spell:` or `feat:`, from the rules' search procedures), `:::` and `> [!`, `blocks.ts` draws blocks' lines (a bar per nesting level, callouts
  in their tone), `uploads.ts` pastes and drops files (`fileMarkdown` in `app/upload.ts` writes each kind's
  Markdown), `theme.ts` uses the design system's CSS variables). The Preview pane is the server's rendering. The viewer preloads the editor for those who can edit.
  One route edits both new and existing notes: `edit/[noteId]/`, with `new` as the id (`?title=`, `?parent=`).
  Ctrl+S saves and stays (a new note's address then becomes `edit/<id>`, the same editor kept: the page keys its
  editor on the id, except the one it just created); the Save button saves and closes. Unsaved changes are asked
  about before leaving (`beforeLeave` and `beforeunload`); `leave()` is for leaving on purpose. The page fetches
  its note itself (no loader), so each opening starts from the note as it is.
- **History, conflicts and the trash**: `server/versions.ts` writes `note_versions` (a full copy after each create,
  save, rename rewrite, restore and untrash; `notes.version` is the latest). Anything that changes a note's content
  bumps `version` in the same statement and calls `recordVersion` in the same transaction. `notes.update` takes a
  `baseVersion` and refuses with CONFLICT (`STALE_VERSION`) when the note moved past it; the editor tells that from
  a title clash (also CONFLICT) by fetching the note's version, and shows `_parts/conflict-dialog.tsx`.
  `server/history.ts` lists, shows, restores (as a new version) and compacts, for owners and editors only: readers
  never see past versions. `server/trash.ts`: deleting moves a note to `note_trash` (the row goes; its versions
  stay), restoring writes its last version back under its id, and its children (`note_trash.children`) back under
  it if they are still at the top; the daily job purges after 30 days. Deleting does not ask: a toast offers Undo
  (`_parts/deleted-toast.ts`; the layout renders the `Toaster`), except in the editor with unsaved changes. The upload
  sweep counts every version as using its images. Pages: `history/[noteId]/`, `trash/`. Tests:
  `tests/history.test.ts`.
- `server/ulid.ts`: spaces and notes are identified by ULIDs, made by the server (`ulid()`), stored in the `ulid`
  domain (collation "C", so they sort by creation). A note's `createdAt` comes from its id (`ulidTime`). Users keep
  the framework's integer ids.
- `app/routes/layout.tsx`: the `AppShell`. The page's area comes from its URL: `/pathfinder/...` or the notes. The
  bar holds the goblin, the scope (a `Menu`: the open space, "Pathfinder" or "Spaces", switching between them;
  signed in only), then icons: the command palette, the account menu, the theme. The sidebar holds the area's
  content only: inside a space its notes (`_parts/space-notes.tsx`: filter, tags, tree), on the home page the
  spaces, in Pathfinder its links and the caller's characters. Visitors only ever get Pathfinder's sidebar, and
  never see Spaces. The palette asks `rpc.api.search` (`server/search.ts`: names only, notes through
  `notesVisibleTo`) and builds each result's link in `searchEverything`; opened empty, it offers `suggestions()`
  (the space's recent notes and New note, the spaces or characters, places to go), from plain calls since it runs
  outside rendering. The sidebar's tag filter is shared (`_parts/note-filter.ts`): a tag clicked on a note's page
  sets it, and `revealSidebar()` opens the drawer on phones. A space is created in one dialog
  (`_parts/new-space.tsx`, rendered by the layout), opened by `openNewSpace()` from the home page's "Create a space"
  and the scope menu's "+".
- `app/routes/pathfinder/`: spells, feats and characters, ported from the old app's pages. `spells/` and `feats/`
  are lists whose state is the URL (`_parts/url-state.ts`: `?q=`, and the old app's parameter names, lists
  comma-separated), loaded 50 rows at a time as they scroll (`_parts/paged-list.ts`, plain calls: the rules only
  change on import), filtered in a panel (`_parts/filters.tsx`); the filters that are on show beside the list as tags
  that remove themselves (`ActiveFilters`). Schools and feat types have colors of their own beyond the design
  system's (`_parts/tones.ts`). An entry (`[spellId]/`, `[featId]/`) opens in a
  dialog over its list (`_parts/detail.tsx`): each history entry records in `history.state` how many steps it is
  from the list, and closing goes back that many, or replaces the entry with the list when it was reached
  another way. The text is HTML from the server (`server/rules/prose.ts`, the details' `prose` sections). Tests:
  `tests/rules-pages.test.ts`. `characters/` holds the spellbooks: a `layout.tsx` asks visitors to log in,
  and the list and a spellbook replace each other under it. A spellbook (`[characterId]/`) has three tabs in
  `?tab=` (Today, the spellbook or spells known, Granted), and opens spells over itself
  (`[characterId]/spells/[spellId]/`, the same `_parts/spell-entry.tsx` as the spell list). Changes call the
  procedures and the page follows through the character's live query: no optimistic updates, unlike the old
  app. Forms are plain modals (`app/routes/_parts/modal.tsx`, not in history). Tests: `tests/spellbook-pages.test.ts`.
- `app/routes/spaces/[spaceId]/page.tsx`: the space's front page (`_parts/space-home.tsx`: name, settings,
  description, pinned and top notes as cards, what changed lately), or, when a note, the editor or the members are
  open in its outlet, the breadcrumb bar above them (`_parts/space-bar.tsx`, which finds the note's parents in the
  space's tree, and names the page last: Edit, History, New note, Members, Trash). The editor is in its `_parts/`
  too. A note's page shows Edit and New child note; Pin, History and Delete are in its "⋯" menu (deleting returns
  to the parent, or the space).

## Adding to the notes

New features (a map, a fantasy calendar, a timeline...) are meant to plug in, not to change the renderer, the editor
or the stores. Find the recipe that fits; the files it names are all you need to read.

**A construct whose output is HTML** (most of them). Choose the syntax: `:::name` when its content is Markdown (a
box, a layout), ` ```name ` when it is data of its own (a map's pins, a calendar's months). Then:

1. `server/blocks/<name>.ts`: a `BlockRenderer` (`types.ts`): `render(block, ctx)` returns HTML. `block.content`
   is the source inside; `block.args` the rest of the opening line. Escape what the author wrote (`escapeHtml`),
   or pass Markdown through `ctx.render` / `ctx.inline`. Links written as `[[Title]]` inside `ctx.render` are
   resolved and checked for visibility like the rest of the note. Use `ctx.id()` for ids. Classes are `md-<name>`.
2. One line in `server/blocks/index.ts` (`CONTAINERS` or `FENCES`), and its name in `app/markdown/constructs.ts`
   (`tests/blocks.test.ts` fails until the two agree). The editor then completes it and draws its line bars.
3. Its look in `_parts/note-blocks.ts`. Lay it out with container queries (`"@container (min-width: 36rem)"`),
   not breakpoints: the note may be in the narrow Split pane.
4. A template in `app/markdown/snippets.ts` if it belongs in the Insert menu.
5. A test in `tests/blocks.test.ts` (render a body, check the HTML), and an example in the kitchen sink,
   `server/starter/kitchen-sink.md` (`tests/starter.test.ts` fails until it uses every construct). New spaces start
   with it when "Start with the guide" is ticked; `server/starter/start-here.md` is the guide, kept in step with
   what the app does.

Files it names by upload URL are already kept by the upload sweep, which looks for each file's id in note bodies.
Code it shows goes through `highlight(code, language)` (`server/highlight.ts`).

**A construct that needs data from the database** (notes with a `location` property for a map, events for a
calendar). Renderers are synchronous and get no database: the data is fetched before rendering and handed in
through `BlockContext`, as queries are. Follow `server/query/run.ts`: a function that finds the construct's
sources in a body and fetches what they need through `notesVisibleTo`. Add its result to `RenderData`
(`server/markdown.ts`), load it in `loadRenderData` (`server/render.ts`, which every caller of `renderMarkdown`
uses), and give `BlockContext` a field to read it. For the page to
stay live, the data must be covered by the tags those procedures already follow (the space's tag covers its notes).
Add the new way to reach notes to `tests/access.test.ts`.

**A construct that needs code in the browser** (pan and zoom, flipping a calendar's months). The server still
renders a complete, static version, which works on its own. The construct marks its root
`data-construct="<name>"`, with its settings in data attributes. After setting its HTML, `NoteBody`
(`_parts/note-body.tsx`) finds those roots and loads `_parts/constructs/<name>.ts` with a dynamic `import()`, which
adds behavior to the static HTML and returns a cleanup that runs when the HTML is replaced. The agreed design, not
built yet: ` ```controls ` came first and is different (below), as it changes the whole page.

**Controls** (` ```controls `, the first construct with browser code). On the note's page, `NoteBody` gets `live`
and starts `_parts/live-note.ts` (statically imported: the evaluator ships with the note page): it enables the
controls, fetches `notes.context` (the reader's visible notes as `StoredNote`s: properties and the `vars`
column, never bodies; measured 2026-12-09 at 2000 notes with six properties and a vars block each: 1.2 MB of
JSON, 116 KB gzipped, 36 ms to parse their vars, 30 ms to recompute a page with three queries, a meter, a plot
and two values), and on each change records the value (`_parts/overrides.ts`: per note, in memory) and
recomputes every marked part with `recomputedHtml`, throttled to `THROTTLE_MS` while dragging. Controls are
painted in place (`_parts/live-controls.ts`), never replaced, so the one being dragged keeps the pointer.
The rail marks the properties set and not saved (`dd[data-changed]`); `_parts/note-bar.tsx` (the note's sticky
bar, which also holds Edit, New child note and "⋯") resets them (`#controls-bar`), and for editors saves them with
`notes.setProperties`
(this note only, only properties its controls set, against its version); the values are forgotten once the page
shows the saved version. Preview, History and a space's description pass no `live`: their controls stay disabled.
Tests: `tests/controls.test.ts` (shared code), `tests/controls-browser.test.ts` (the page),
`tests/access.test.ts` (who sees and saves what).

**A query output** (a timeline, a calendar of notes): its name in `OUTPUT_KINDS` (`app/markdown/query/ast.ts`; the
parser and the editor's completion follow) and a renderer in `OUTPUTS` (`app/markdown/compute/outputs.ts`), plus a
test in `tests/query.test.ts` and its entry in `docs/queries.md`.

**A computed construct** (a block whose content computes in the note, like ` ```vars `): a `BlockOutcome` kind and
its entry in `COMPUTED` (`app/markdown/compute/outcomes.ts`: its content and the context to an outcome, never a
throw), its HTML from the outcome in shared code, in `blockHtml` (`compute/redraw.ts`: the browser redraws it on a
page with controls), a line in `server/blocks/computed.ts`, and what `render_note` and `computedProblems` make
of it (`server/fs/queries.ts`).
Then the steps of an HTML construct above.

**A query function**: its name, arguments and summary in `FUNCTIONS` (`app/markdown/query/functions.ts`; the parser
and the editor's completion follow), what it does in `IMPLEMENTATIONS` (`app/markdown/compute/implementations.ts`:
never throw, give null), a test in `tests/query.test.ts`, and a row in `docs/queries.md`.

**A kind of value in queries** (in-world dates, distances): `kindOf`, `compareText`, `toNumber` and `toText` in
`app/markdown/compute/values.ts` decide what a property's text is, how two values compare and how they show. A fantasy calendar's dates
belong there, read through the space's calendar. Where a space keeps such settings is not decided yet: ask. Then
`docs/queries.md`.

**Anything else that touches notes**: a new place that can hold a file goes in the sweep's "in use" query
(`server/files.ts`). Anything that changes a note's content bumps `version` and calls `recordVersion` (History,
above). Anything that returns notes goes through `notesVisibleTo`.

## Many notes

`bun run seed <username> [notes = 2000] [depth = 8]` adds a generated space to the dev database (through the running
Postgres, if any): a 40-level chain, a bushy tree, tags, links and math. `tests/tree.test.ts` uses the same generator.
Measured with 2000 notes (2026-12-02): the tree query is under 15 ms and 365 KB of JSON; opening a note 39 levels down
shows the page and sidebar in 0.4 s; an edit reaches the sidebar in 0.2 s. What keeps it there:

- The tree builds its parent → children map once (`createMemo`), and its rows are keyed by id (`keyed`): a refetch
  brings new objects, and keyed by object, `<For>` rebuilt every row (it took 3 to 5 s).
- Branches are closed except on the way to the open note, which the sidebar scrolls into view.

## Testing

Same setup as the testbed (see `apps/testbed/CLAUDE.md`): `createTestDatabase()` per file, `tests/auth-helpers.ts`
for users, `Bun.WebView` with a polling `waitFor`. `tests/access.test.ts` is the list of who sees what; extend it
with every new way to reach a note.

Logging in is Discord only, so every server a test starts takes `discord: fakeDiscord.login` (from
`tests/auth-helpers.ts`: one fake Discord for the whole run), and `signUp(base)` is a first Discord login with a new
account. There is no attempt limiter to raise. `tests/login.test.ts` covers the login itself; it sets
`fakeDiscord.account` (who the authorize page logs in) and puts it back after.

MCP tests (`tests/mcp.test.ts`) get a token with `grantAccessToken` (no sign-in) and call through the SDK's client,
pinned to protocol 2026-07-28 as Claude is. A bare JSON-RPC POST without the 2026 envelope is answered the 2025 way,
as an SSE stream (`tests/oauth.test.ts` reads it).

`tests/storage.test.ts` runs the same checks on the folder and on the real bucket. `bun test` loads the app's `.env`,
so the bucket's part runs (over the network, about a second) whenever the keys are there, and is skipped otherwise. It
writes under `_test/<run id>/` and deletes what it wrote. Every other test that stores files uses a folder.

`tests/production.test.ts` builds the app, runs `server.js` as the droplet does, and opens every page in the
browser: each must render, then send no WebSocket message for a second. It is the only test without hot refresh,
which hides some bugs (Gotchas). The build knows only the real Discord, so it logs in with `createSession` (from
`/testing`) and a cookie. A new page or route goes in its list.

## Gotchas

- **A live query read untracked throws while it refetches** (`PENDING_ASYNC_UNTRACKED_READ`), which lands in the
  route's `error.tsx`. That includes the body of a `<For>` callback and event handlers: read live data in JSX only,
  and take ids for calls from `props.params`.
- **Never make a live query inside the `<Loading>` that waits for it when a child reads it while being built**
  (`untrack(() => props.x)`, `createSignal(props.x)`): in the production build the boundary rebuilds the component,
  which makes a new query, forever. Make the query outside and put `<Loading>` around the reader
  (`edit/[noteId]/page.tsx`). Dev and the other tests never show it: hot refresh wraps every component. Only
  `tests/production.test.ts` does.
- The first `Bun.WebView` of a run can take several seconds to start: give the `beforeAll` that opens it a longer
  timeout.
- **Tests type into the editor** with `view.click` on `.cm-content` and `view.type` (`writeText` in
  `tests/browser.test.ts`): CodeMirror ignores a `value` set from a script. Its text is in `#note-body-value`.
  Choose a completion with a click: Enter right after the list opens is ignored (`interactionDelay`).
- **`view.type` fires no keydown**: it inserts text like a paste, into the last focused field even after a blur.
  To test what keydown does, send real keystrokes through `view.cdp("Input.dispatchKeyEvent", ...)`
  (`keystrokes` in `tests/chat-browser.test.ts`).
- **A `<select>` whose options come from a live query** loses its choice when the query refetches: `<For>` keys
  by object, a refetch brings new ones, the options are rebuilt, and the browser falls back to the first while
  the `value` binding, unchanged, sets nothing. Give each option `selected={option === current}` (the chat's
  pickers).
- **Solid 2 batches signal writes**: setting a signal twice in one handler reads the old value the second time.
  Build the new value first, then set it once (`tag-input.tsx`).
- `Bun.markdown`'s `hardSoftBreaks` does nothing in Bun 1.4.5 (nor does `latexMath`): `server/rules/prose.ts`
  turns a paragraph's newlines into `<br />` itself.
- Chrome ignores `autofocus` on a `<dialog>`: `showModal()` focuses its first button, ringed from the start, and a
  dialog may not take a `tabindex` (Solid's types refuse it). Give its title `tabindex={-1}` and `focus()` it after
  `showModal()` (`pathfinder/_parts/detail.tsx`).
- CodeMirror's `EditorView.theme` names the design system's CSS variables by hand (`var(--colors-fg)`); Panda
  does not check them. Grep `styled-system/styles.css` after renaming a token.
