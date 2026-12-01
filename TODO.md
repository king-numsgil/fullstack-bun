# TODO

Gaps, open questions and things noted for later. Discuss before building any of them.

## Open questions

### Dev: new route folders are not watched

Bun 1.4.5's dev server does not watch folders created after it started: a new route appears (the generated tree
changes), but edits inside its folder need a restart. `watchRoutes` warns once per new folder. A fix could be a
supervising dev process that restarts the server when folders appear.

### Bun APIs type-check in browser code

`tsconfig.json` sets `"types": ["bun"]` for the whole project, so `Bun.file(...)` in a `page.tsx`, `layout.tsx`,
`error.tsx` or a page's `route.ts` passes `bun check` and only fails at runtime, in the browser. The server-only guard
stops browser code from importing `app/routes/api/` or `server/`, but not from using Bun globals directly.

A fix could be separate tsconfigs: browser code (`app/` except `app/routes/api/`) without the Bun types, server code
(`app/routes/api/`, `server/`, `server.ts`, `framework/` server parts) with them. Check first how `bun check` handles
several tsconfigs, and where shared files (`framework/rpc/`, `framework/router/`) belong.

### Head tags are browser-only

`@solidjs/meta` tags are set in the browser, so link previews and crawlers only see `app/index.html`'s static head.
Fixing it means rendering head tags on the server, at least for the matched route's title and meta.

### Query results are not checked against the tables

Every query names its row type (`db<Todo[]>`), and nothing checks it: a renamed column still compiles. An idea: after
migrating, codegen reads the dev database's schema and writes a type per table (`server/db.gen.ts`). That would still
not check a query's own columns against the type it names.

## Future plans

### Next: the framework as its own package

Goal: the framework lives apart from app code, so app sessions never need to read its internals. Do it before the
real app (rules, notes, MCP) moves in, while the todo app is the only code on the framework.

Proposed (2026-11-30), to confirm before starting: Bun workspaces in this repo.

```
packages/framework/     the framework (@numsgil/framework)
apps/testbed/           today's todo app: the framework's test bed, with its tests
apps/numsgil/           the real app, later
```

What was found in `framework/`: it never imports app code, only itself through `@/framework/...`. The route
generator's folders and `migrate()`'s directory are already options. The work:

- **Self-imports become the package name**, including in what the generators write into `routes.gen.ts` and
  `api.gen.ts` (`framework/routes/pages.ts`, `framework/routes/api.ts`).
- **Hard-coded app paths become one config the app passes**: `HOME_PAGE` in `framework/build.ts`, `SERVER_ONLY` in
  `framework/plugins/server-only.ts`, probably `framework/dev.ts`.
- **`bunfig.toml`** points its plugins into the package; `panda.config.ts` imports the preset from it. The framework
  styles only through preset recipes, so Panda does not need to scan the package.
- **`exports` point at `.ts` files**: Bun runs TypeScript, so there is no build step.
- **Tests stay with the testbed**: most are framework tests that use the todo app as their subject. The real app gets
  its own.
- **A CLAUDE.md per package**: the framework's internals and gotchas in `packages/framework/`, only its public API and
  the app's own rules in the app's. Nested CLAUDE.md files load only when their folder is touched.

A separate repo (the framework as a git dependency) was weighed: stronger separation, but every framework change the
app needs would mean two repos and `bun link`. Splitting later is easy once the boundary is clean.

### MCP transport (for claude.ai), not started

Goal: consolidate side projects onto this framework, one of them a custom MCP server (mostly reads and writes on
the app's data, plus image generation through TAMS). Its tools would be the app's own procedures, served as a third
transport next to HTTP and the WebSocket, so `(authed)/`, `(admin)/` and `server/policies.ts` apply unchanged.

**Before starting, ask the user for the source of their current MCP server**, which already works with claude.ai.
Read it first: it shows what claude.ai actually sends (spec version, headers, OAuth flow), how the tools are cut and
described, and how TAMS image generation is handled. Not linked here on purpose; ask for its location when it is
needed.

What was found (2026-11-30, MCP spec 2026-07-28):

- **Transport**: small. Both transports already call `runProcedure` (`framework/rpc/core.ts`); MCP would be a third
  caller. The 2026-07-28 Streamable HTTP transport is stateless: one `POST /mcp` per JSON-RPC message, answered with
  plain JSON (SSE optional), `MCP-Protocol-Version` and `Mcp-Method` headers, Origin validated. `tools/list` and
  `tools/call` first; no official SDK needed (a few hundred lines).
- **Which spec version claude.ai speaks is unknown**: log what it sends first. Older clients use the previous
  protocol (`initialize` handshake, `Mcp-Session-Id` sessions), which may need supporting too.
- **Tools are opt-in**, with an explicit description on the procedure (`mcp: { description }`): nothing exposed by
  default, since a mutation as a tool lets an AI act as the user.
- **Input schemas**: tools need JSON Schema; valibot 1.5 has no export. Use `@valibot/to-json-schema` (agreed).
- **Auth: OAuth 2.1 per the spec**, since claude.ai is the client: the app becomes an authorization server for its MCP
  endpoint (protected resource metadata, authorization server metadata, a consent page reusing the login, PKCE,
  audience-bound tokens, refresh, client ID metadata documents). The bulk of the work and of the tests. Not to be
  confused with Discord login, where the app is an OAuth client; in production the consent page would log in through
  it. Personal access tokens (`Authorization: Bearer`) would be the smaller option for clients that accept headers
  (Claude Code), not for claude.ai.
- **Trying it with claude.ai needs a public HTTPS URL** (a tunnel or the droplet); automated tests can drive the whole
  flow with a fake OAuth client.
- **Image generation (TAMS)**: decide whether a tool waits or returns a job to poll, and whether images come back
  inline or as links the app hosts. TAMS credentials stay on the server.
- Not planned for a first version: MCP subscriptions (live data), the stdio transport.

### Pathfinder rules and worldbuilding notes, not started

Goal: the user's three personal apps become one app on this framework: Pathfinder 1E rules (feats and spells, from
the books), worldbuilding notes that refer to the rules, and the MCP server (see above) reading both. They share their
data on purpose; folders by domain are for readability, not isolation. Rules are the bottom layer and never import
from notes.

**Before starting, ask the user for their existing app's code**, plus the rules pipeline that already exists: a polite
scraper of Archive of Nethys (feats and spells), Markdown cleaned up by an LLM, then JSON for a database import. Read
it first, with samples of the JSON (an awkward feat and spell included), and design the tables from what is really
there. Not linked here on purpose; ask for its location when it is needed.

Points raised so far (2026-11-30), not yet decided:

- **A stable ID per entry** (AoN's ID or a slug from it): notes link to it, and the import updates rows in place, so
  re-running it after a fix keeps every link.
- **Validate the JSON on import** with a valibot schema: an LLM step can drop a field or mangle a prerequisite list.
- **Keep each entry's source URL**, to tell scrape, LLM and book errors apart.
- **Columns for what gets filtered or joined** (spell level per class, school, prerequisites, feat types), Markdown
  for the rest.
- **The JSON is the source, the tables are derived from it**: a re-runnable command (`bun run import-rules`), not a
  migration.
- Rules text on AoN is OGL: fine for a private app; leave out Paizo's product identity if it ever goes public.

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
- Tension to keep in mind: production apps are meant to log in through OAuth, not passwords, so email there would
  mostly be notifications, not password resets.

## Design system follow-ups

- **Numsgil has few interactive components.** It covers tokens, plain elements and CSS-only recipes (`button`,
  `field`, `panel`, `tag`, `alert`, `toggleSwitch`, `dataTable`, `meter`, `navLink`). The one piece with behavior is
  `dialog`, a recipe for the platform's modal `<dialog>`. Menus, dropdowns, tooltips, tabs, toasts and comboboxes do
  not exist yet. Even `toggleSwitch` is only a style; the page handles the click.
- **Leaning toward platform primitives, built as they are needed** rather than as a full kit up front.
  `<dialog>` with `showModal()` gives focus trapping, Escape and a backdrop. The `popover` attribute gives light
  dismiss and the top layer. CSS anchor positioning places menus and tooltips. Each piece is a small Solid component
  with a recipe for its look. The alternative is a headless library skinned with recipes, but most target Solid 1:
  check one against Solid 2 before relying on it.
- **Portals are probably unneeded.** Solid 2 has `<Portal mount?>` (`@solidjs/web`), but `<dialog>` and `popover`
  render in the top layer, which already escapes `overflow` and `z-index`.

## Auth follow-ups

- **The server-only guard does not cover `framework/`.** `framework/auth/routes.ts`, `sessions.ts` and
  `framework/db/` are server code, but only `app/routes/api/` and `server/` are guarded: a page importing them by
  mistake would not be caught (today none does; the build output was checked by hand). `framework/auth/` mixes in
  `client.ts`, so the folder cannot simply be added: split server and browser files first.
- **The per-IP attempt limit sees the proxy's IP behind a proxy**, so it would block everyone at once. It needs an
  option to trust `X-Forwarded-For` from a known proxy.
- **Attempt limits live in memory**, per process, and reset on restart.
- **Expired sessions are only deleted when their user logs in again.** A periodic cleanup (or at server start) would
  keep the table small.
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
- **`framework/router/route.ts` shares its name with pages' `route.ts`.** Possibly confusing when reading; a rename
  (`define.ts`?) was suggested but not decided.
