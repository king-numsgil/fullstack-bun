# numsgil.co

The user's own app (their domain is numsgil.co): spaces of Markdown notes with `[[links]]`, math and per-note
sharing. The Pathfinder rules and the MCP server join it later. Why it is shaped this way: `docs/decisions.md`, "The
notes app"; what is left: `TODO.md`, "Notes app follow-ups". Notes are not only worldbuilding (also a game design
document and physics research): keep names and features general.

## Where things are

- `server/policies.ts`: who sees and changes what. `notesVisibleTo` / `notesEditableBy` are SQL fragments on the
  `notes` table; `requireRole` throws NOT_FOUND for non-members and FORBIDDEN for a role too low. Every query that
  returns notes, links included, goes through `notesVisibleTo`.
- `server/notes.ts`, `server/spaces.ts`: the stores the procedures in `app/routes/api/(authed)/` call.
- `server/markdown.ts`: the renderer (math swapped out, `Bun.markdown.html`, `HTMLRewriter` for links and address
  checks, Temml). Readers get its HTML, never a note's Markdown.
- `server/storage.ts`: stored files behind one interface, `s3Storage()` (an S3 bucket, Cloudflare R2, whose keys
  `Bun.s3` reads from `.env`; public files open under `S3_PUBLIC_URL`, https://cdn.numsgil.co) or
  `folderStorage(dir)` (tests, under `.data/test-files/`, served at `/files/*`). `storageFromEnv()` picks: the bucket
  in dev and production, a folder whenever `NODE_ENV` is "test". On R2 the whole bucket is public through that
  domain: `put`'s `public` option changes nothing there.
- `server/files.ts`: image uploads. `POST /uploads/<space id>` is a plain route in `server.ts`, not a procedure (the
  body is the raw file), so it checks the origin, the session and the role itself. Uploads are public; `files` rows
  keep each one's URL. `files.sweep` deletes uploads unused for a day, run daily by `server.ts` (not in tests). A new
  place that can hold an image (a column, another table) must be added to its "in use" query.
- `server/ulid.ts`: spaces and notes are identified by ULIDs, made by the server (`ulid()`), stored in the `ulid`
  domain (collation "C", so they sort by creation). A note's `createdAt` comes from its id (`ulidTime`). Users keep
  the framework's integer ids.
- `app/routes/layout.tsx`: the `AppShell`. Its sidebar lists the caller's spaces and, inside one, that space's notes
  (`_parts/space-notes.tsx`: filter, tags, tree).
- `app/routes/spaces/[spaceId]/page.tsx`: the space's front page (`_parts/space-home.tsx`: name, settings,
  description, pinned and top notes as cards, what changed lately), or, when a note, the editor or the members are
  open in its outlet, the breadcrumb bar above them (`_parts/space-bar.tsx`, which finds the note's parents in the
  space's tree). The editor is in its `_parts/` too.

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

`tests/storage.test.ts` runs the same checks on the folder and on the real bucket. `bun test` loads the app's `.env`,
so the bucket's part runs (over the network, about a second) whenever the keys are there, and is skipped otherwise. It
writes under `_test/<run id>/` and deletes what it wrote. Every other test that stores files uses a folder.

## Gotchas

- **A live query read untracked throws while it refetches** (`PENDING_ASYNC_UNTRACKED_READ`), which lands in the
  route's `error.tsx`. That includes the body of a `<For>` callback and event handlers: read live data in JSX only,
  and take ids for calls from `props.params`.
- The first `Bun.WebView` of a run can take several seconds to start: give the `beforeAll` that opens it a longer
  timeout.
