# TODO

Gaps, open questions and things noted for later. Discuss before building any of them.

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

### App paths are conventions, not config

The split planned "one config the app passes" for the app paths the framework hard-codes (`HOME_PAGE` in `build.ts`,
`SERVER_ONLY` in `plugins/server-only.ts`, `server.ts` in `dev.ts` and `build.ts`, `db/migrations`, `.data/`). It
was not needed: they resolve against the app's folder (`appRoot()`: the current directory, or `NUMSGIL_APP_ROOT` for
the dev server, which runs from the workspace root). Worth a config only if an app ever needs a different layout.

### Two apps' dev servers at once

Every app's dev server would run from the same workspace root and read the same root `bunfig.toml`, which is fine
while all apps use the same plugins. Two at once also need different ports (`PORT`) and Postgres clusters (each
app has its own `.data/`, but both default to port 55432). Not tried.

## Future plans

### MCP transport (for claude.ai), built; works with Claude Code, claude.ai not tried

**Built** (2026-12-04): `createMcpServer` (`packages/framework/mcp/server.ts`), procedures opt in with a `tool`
option, mounted in both apps at `/mcp`; tests in `apps/testbed/tests/mcp.test.ts` and
`apps/numsgilco/tests/mcp.test.ts` (the SDK client, both protocol eras). **Tried** (2026-12-04) by the user with
Claude Code against numsgil.co's dev server: sign-in through the consent page and Discord, then Claude listed the
spaces, created a note, renamed it and added front matter, and the open app updated live. Next: claude.ai through a
tunnel or the droplet. Open:

- **Text only**: results are one text block. No `structuredContent`/`outputSchema`, images (TAMS) or resources.
- **No progress or long calls yet**: a call answers when the procedure returns; TAMS will need progress
  notifications (`responseMode` "auto" upgrades to SSE when a handler sends one) or tasks.
- **The tool list is fixed** at startup, the same for every user: tools a user may not use (an admin's) are listed
  and refused when called. `subscriptions/listen` is answered by the SDK, and nothing is ever published on it.
- **The procedures' `.describe()`s and descriptions are the model's whole manual**: worth reading again after the
  first real sessions with Claude.

Goal: consolidate side projects onto this framework, one of them a custom MCP server (mostly reads and writes on
the app's data, plus image generation through TAMS). Its tools would be the app's own procedures, served as a third
transport next to HTTP and the WebSocket, so `(authed)/`, `(admin)/` and `server/policies.ts` apply unchanged.

**The user's current MCP server** works with claude.ai and was read on 2026-12-04 (findings below). Not linked here
on purpose; ask the user for its location when it is needed again.

How it works: a plain `Bun.serve` plus the official SDK (`@modelcontextprotocol/server` v2, `createMcpHandler`, zod
schemas), stateless, building a fresh `McpServer` per request. Its own OAuth 2.1 authorization server for one user
(about 470 lines): RFC 9728 and RFC 8414 metadata (also under the `/mcp` suffix and `openid-configuration`, since
clients probe several paths), dynamic client registration with the `client_id` an HMAC-signed blob (nothing stored),
redirect URIs from an allowlist (`https://claude.ai/api/mcp/auth_callback`, the same on claude.com, localhost),
PKCE S256 only, signed stateless access and refresh tokens bound to the `/mcp` audience, login attempts limited in
memory. Tools copy the reference filesystem server's names, which models know (`directory_tree`, `list_directory`,
`read_file`, `read_multiple_files`, `search_files`, `write_file`, `edit_file` with exact `oldText`/`newText`
replacements, `move_file`, `delete_file`), with annotations (`readOnlyHint`, `destructiveHint`...), errors returned as
`isError` text written for the model, and server `instructions` worth carrying over word for word. Long calls (TAMS
renders) stay open: the SDK pings every 5 s (`keepAliveMs`), Bun's `idleTimeout` is 255 s.

What claude.ai sends, from that server's request log (2026-12-04):

- **Everything speaks protocol 2026-07-28**: no `initialize`, no `Mcp-Session-Id`. Each conversation sends
  `server/discover`, `tools/list`, `tools/call`, then `subscriptions/listen`. Client info and capabilities come in
  every message's `_meta` (`io.modelcontextprotocol/clientInfo`, `.../clientCapabilities`, `.../protocolVersion`);
  the `Mcp-Method` header always matches the method. User agent `Claude-User` on everything: all of it, the local
  CLI included, arrives through Anthropic.
- **Every tool call comes from Claude Code**, both from claude.ai in a browser and from the Desktop app, which run a
  Code session behind the chat: `claude-code` `2.1.337-ccs...`, declaring the `io.modelcontextprotocol/tasks`
  extension, `io.modelcontextprotocol/ui` (MCP Apps), form and URL elicitation, and `roots`. Its calls carry
  `progressToken`, `claudecode/toolUseId`, and `com.anthropic/session` (one value per conversation). The local CLI
  (`2.1.336`) declares the same minus `ui`.
- **The claude.ai clients only discover and list**: `claude-ai` 0.1.0 (`ui`) and `Anthropic/ClaudeAI` 1.0.0 (`ui`,
  sometimes `skills`) send `server/discover` and `tools/list`, never `tools/call`.

What Claude's connector docs say (claude.com/docs/connectors/building: `authentication`, `lazy-authentication`,
`testing`, `troubleshooting`; read 2026-12-04). They list protocol versions only up to 2025-11-25, so they may lag:
where they disagree with the log above, the log wins.

- **Registration**: Claude uses a Client ID Metadata Document (CIMD) when the authorization server metadata has
  `client_id_metadata_document_supported: true` and `"none"` in `token_endpoint_auth_methods_supported`, else dynamic
  client registration (DCR). Both register a public client. Claude Code's document is
  `https://claude.ai/oauth/claude-code-client-metadata`; the hosted apps (web, Desktop, mobile, Cowork) share one
  Anthropic-hosted document whose URL the docs do not give. Check that a document's `client_id` equals its URL and
  that `redirect_uri` is in its `redirect_uris`; the consent page names the URL's host, not `client_name`
  (self-asserted). The MCP spec (2026-07-28) also ranks CIMD above DCR.
- **Redirects**: the hosted apps use `https://claude.ai/api/mcp/auth_callback`. Claude Code uses a loopback redirect
  on a port that changes per session: match `localhost`, `127.0.0.1` and `[::1]` with any port.
- **Discovery** starts from a 401 (a `WWW-Authenticate` on a 200 is ignored) with
  `Bearer resource_metadata="..."`; without it, Claude tries `/.well-known/oauth-protected-resource/<path>`, then the
  root. Then `/.well-known/oauth-authorization-server`, then `openid-configuration`. It uses the first entry of
  `authorization_servers`, with no fallback. Discovery documents are cached about 5 minutes.
- **`resource`** (sent on authorize and token requests) is the canonical MCP URL: lowercase scheme and host, path
  included, no trailing slash, fragment or default port. Compare canonical forms.
- **Scopes**: Claude requests the 401's `scope`, else all of `scopes_supported`, and adds `offline_access` only when
  it is listed there (that is how it gets a refresh token). A `403` with `Bearer error="insufficient_scope",
scope="..."` asks for more (step-up): list every scope still needed. A 401 or 403 must come from the HTTP handler,
  before the SDK runs: an `isError` result never starts sign-in.
- **Tokens**: Claude refreshes on a 401 and up to 5 minutes before expiry. Rotate refresh tokens, the new one in the
  same response; a dead one gets `invalid_grant`, nothing else. `/token` takes form-encoded bodies (a 415 breaks it),
  `/register` JSON. Discovery, registration and token requests get 10 s, refreshes 30 s.
- **Network**: the host must resolve to public IPv4 only; Claude's traffic comes from `160.79.104.0/21`; a redirect
  to another host drops `Authorization`.
- **Tool calls** on claude.ai and Desktop: 240 s timeout, results up to about 150,000 characters (Claude Code: its
  own settings, `MCP_TOOL_TIMEOUT`, `MAX_MCP_OUTPUT_TOKENS`). Long jobs: MCP tasks.
- **Testing**: claude.ai cannot reach localhost (a tunnel: `cloudflared tunnel --url ...` or `ngrok`; there is no
  staging, the real thing is the test). Claude Code can, with `claude mcp add --transport http <name> <url>`: the
  whole flow runs locally, CIMD and loopback redirect included. Sign-in errors on claude.ai carry an `ofid_`
  reference.

What Claude Code 2.1.336 did against a throwaway authorization server (2026-12-04; CIMD and DCR offered, 2-minute
access tokens, `scopes_supported: ["mcp", "offline_access"]`):

- **Sign-in**: discovery through `/.well-known/oauth-protected-resource/mcp`, then `oauth-authorization-server`
  (each fetched twice, `MCP-Protocol-Version: 2025-11-25`, user agent `Bun/1.4.6`). It chose CIMD:
  `client_id=https://claude.ai/oauth/claude-code-client-metadata`, whose document says `client_name: "Claude Code"`,
  `redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"]`, `token_endpoint_auth_method: "none"`.
  The authorize request had `scope=mcp offline_access`, `prompt=consent`, S256 PKCE, the redirect
  `http://localhost:46939/callback` (the same port on every try) and `resource=http://localhost:4870/mcp`; the token
  request repeated `resource`. `claude mcp login` needs a real terminal (`--no-browser` waits for a pasted URL), and
  Bun's PTY (`Bun.spawn`'s `terminal`) is POSIX-only: on Windows the sign-in was done by hand, once.
- **Calls** (`claude -p --model haiku`): protocol 2026-07-28, as claude.ai's are: `server/discover`, `tools/list`,
  `subscriptions/listen`, `tools/list`, `tools/call`, user agent `claude-code/2.1.336 (sdk-cli)`.
- **Refresh**: with 90 s left it used the token as it was (no early refresh); once expired, it refreshed before
  calling `/mcp` (no 401 first), with one request carrying `resource`, then used the rotated token. No two refreshes
  raced.
- **Revoked grant**: the access token got a 401; Claude Code tried its refresh token, got `invalid_grant`, dropped
  its tokens, fetched the metadata again, got a 401 without a token, and left the server's tools out: the model was
  told there is no such tool. Interactively, `/mcp` offers to sign in again.

Decided and leaning:

- **Use the official SDK** for the transport (decided 2026-12-04): one more dependency, but it is proven with these
  clients and already speaks 2026-07-28 (`server/discover`, `subscriptions/listen`) as well as the older protocol.
  **Built** with `@modelcontextprotocol/server` 2.4.0's `createMcpHandler` and a low-level `Server` per request.
- **Tools are filesystem tools** (decided 2026-12-04, `docs/decisions.md`, "MCP: notes as files"): the names and
  parameters of the user's current server, a note as `/<space>/<parents...>/<title>.md` (titles, not slugs), front
  matter for tags, properties and visibility, missing parents created empty. **Built as procedures**
  (`apps/numsgilco/server/fs/`, `app/routes/api/(authed)/fs/`, `tests/fs.test.ts`), served over MCP. Open:
  a full-text search tool (and one for the query language), and attachments (`![name](address)`) have no file of
  their own.
- **Tools are opt-in**, with an explicit description on the procedure (built as `tool: { description }`): nothing
  exposed by default, since a mutation as a tool lets an AI act as the user. The filesystem tools are procedures of their own
  (a folder such as `app/routes/api/(authed)/fs/`) calling the stores, so middleware and policies apply and every
  tool is also an HTTP call, which the tests use. `edit_file`'s exact replacement is one of them (notes are only
  replaced whole today).
- **Input schemas** (decided 2026-12-04): procedures use zod (see `docs/decisions.md`), whose `z.toJSONSchema` gives
  a tool's schema with no options (`io: "input"` is what the SDK asks for). The SDK only publishes that schema: its
  validation is a pass-through, and the call goes through the framework's core (guard, validate, handler) like the
  other transports, so transforms run once. A field JSON Schema cannot express (`z.date()`) throws when the tool list
  is built: a test should convert every tool's schema. **Built** through Standard JSON Schema
  (`~standard.jsonSchema.input`, draft 2020-12), so the framework names no library; the list is built when the
  server starts, so every app test that starts a server converts every schema.
- **Auth: our own OAuth 2.1 authorization server** (decided 2026-12-04), in the framework next to
  `createAuthRoutes`, with the app's own login and sessions behind the consent page. SDK v2 has no authorization
  server (`mcpAuthRouter` is frozen in `@modelcontextprotocol/server-legacy`, Express-based); from the SDK, use only the
  resource-server half (`verifyBearerToken`, `bearerAuthChallengeResponse`, the RFC 9728 metadata helpers, `authInfo`).
  Discord login comes after, with the app as an OAuth client. **Built** (2026-12-04): `createOAuthServer` in
  `packages/framework/auth/oauth/`, the testbed's consent page, `apps/testbed/tests/oauth.test.ts`;
  the design is in `docs/decisions.md`. Still open:
    - **Works with Claude Code** (numsgil.co in dev, 2026-12-04). The hosted apps are not tried yet: through a
      tunnel, which is also how to learn their `client_id` URL for `trustedClients`.
    - **No grace period** for the previous refresh token: a second refresh with it ends the grant. Fine with one
      client per grant (none raced in the spike); revisit if a client is seen refreshing twice.
    - **No DCR**: clients without a metadata document (MCP Inspector) cannot sign in. An opt-in fallback if needed.
    - **Behind a proxy**, pass `origin`: tokens are bound to the resource URL, built from the request otherwise.
    - **numsgil.co mounts it** (2026-12-04): its consent page (`app/routes/oauth/consent/`) logs in through Discord
      and comes back; `/mcp` serves the filesystem tools (`apps/numsgilco/tests/oauth.test.ts`, `mcp.test.ts`).
    - **Pending consents and codes are in memory**: fine for one process, lost on restart (the sign-in starts again).
- **Trying it**: Claude Code against localhost for most of the flow; a tunnel or the droplet for the hosted apps,
  which is also how to learn their `client_id` URL.
- **Image generation (TAMS)**: hold the call open, with progress notifications (every call has a `progressToken`),
  and have the server finish and save the job on its own, so a dropped connection loses nothing. Claude's 240 s tool
  timeout caps that: a longer render needs tasks. Tasks would spare the open call, and the client declares them, but
  they are an extension now and the SDK has no runtime for them (it marks the 2025-11-25 tasks API deprecated):
  later, by hand or once the SDK has them. MCP Apps (`ui`) could show a
  render as it finishes, but to the user only, not to the model. TAMS credentials stay on the server.
- **Does not port**: Dataview (numsgil.co has its own query language), the git history (note versions cover it).
- Not planned for a first version: MCP subscriptions (live data), the stdio transport.

### Pathfinder rules: tables and import done, procedures and pages to port

Goal: the user's three personal apps become one app on this framework, `apps/numsgilco`: Pathfinder 1E rules (feats
and spells, from the books), notes that refer to the rules (started: see `docs/decisions.md`, "The notes app"), and
the MCP server (see above) reading both. They share their data on purpose; folders by domain are for readability, not
isolation. Rules are the bottom layer and never import from notes.

Done (2026-12-04): `data/codex.json` copied from the old app, the tables (migration 0008, the Worker's schema), and
`bun run import-rules` (the Worker's seed, keyed by codex key, upserting). Tested on a small codex and on the real
one in a test database only: **the user runs the first import on production at go-live**. Decisions:
`docs/decisions.md`, "Pathfinder rules". The old app is a Cloudflare Worker (Hono, Drizzle, React with Mantine); ask
the user for its folder when porting, it is the reference for everything below.

Ported (2026-12-04): the lookups (one procedure instead of the Worker's eleven endpoints; deities left out, the SPA
never asked for them), spell search and detail, feat search and detail, all public, in `app/routes/api/rules/`.
Searches take arrays where the Worker took comma-separated strings. Not carried over: the Worker's
`Cache-Control: public, max-age=3600` on rules answers, since procedures cannot set headers; the WebSocket makes it
matter less. On the real codex (a probe), sorting every spell by level or reading the last page takes about 0.1 s,
since each spell's lowest level is computed before paging; other searches stay under 10 ms.

Ported (2026-12-04): characters and spellbooks (migration 0009, `app/routes/api/(authed)/characters/`), the Worker's
twelve routes as procedures, owner only. Live updates through `character:<id>` tags, which the Worker did not have.
A spell or class that a spellbook uses cannot leave the codex: the import fails whole, naming the table (my choice,
open to change: the alternative is dropping those spellbook rows on import). Deleting a domain, bloodline... that a
character lists is not blocked (`source_id` has no foreign key, as on the Worker): it shows as "?".

Left to port, from the Worker:

- **Import the Worker's spellbooks once**: written (2026-12-05), `bun run import-spellbooks` (see
  `apps/numsgilco/CLAUDE.md`). Tried on the owner's own account into the dev database: one character and its 13
  spells came across identical. Left: running it on production at go-live, after `import-rules`
  (`--dry-run` first, then for everyone).
- **Pages**, on the design system (the Worker's are Mantine): spell and feat lists with filters in the URL, detail
  modals stacking in history, characters and the spellbook. Spells and feats are ported (2026-12-05): lists with
  the old filters in the URL, infinite scroll, entries in a dialog over the list that stacks in history. The
  characters list, the spellbook and "Add to spellbook" are ported too (2026-12-05). Not carried over: the old
  app's optimistic updates (a tap waits for the server, then the live query's refetch); worth measuring on a
  phone under latency if it feels slow at the table. The long lists (filters, the character form's class and
  sources) are plain selects, where the old app had searchable ones: a combobox in the design system would
  replace them.
- **MCP tools** for the rules, and `[[links]]` from notes to rules entries.
- **Validate the codex on import** with a zod schema (raised 2026-11-30, not done: the import trusts the file's shape,
  as the Worker's seed did, but checks every reference).
- Rules text on AoN is OGL: fine for a private app; leave out Paizo's product identity if it ever goes public.
- **Where stored files go** (uploads, images, generated art): nothing in app code points at the same folder in dev,
  tests and production, so a relative path or one built from `import.meta.dir` lands somewhere different in each.

    |                              | Working directory | `import.meta.dir`                     | `appRoot()`      |
    | ---------------------------- | ----------------- | ------------------------------------- | ---------------- |
    | Dev (`bun run dev`)          | repo root         | the source file's folder              | the app's folder |
    | Tests (`bun test`)           | the app's folder  | the source file's folder              | the app's folder |
    | Production (`bun run start`) | `dist/`           | `dist/` (measured: bundling moves it) | `dist/`          |

    The build empties `dist/`, so production has no app folder to write into. Decided for the notes app (2026-12-02):
    an object store, a Cloudflare R2 bucket through `Bun.s3`, so no folder is needed in production; tests use a
    folder under `.data/` behind the same interface (`server/storage.ts`), and dev uses the bucket. Uploads into
    notes are public at cdn.numsgil.co; private files (generated images) will go through an app route, from a second,
    private bucket (`docs/decisions.md`).

### Notes app: the editor and Markdown extensions (planned 2026-12-03)

In this order; the user agreed to the plan:

1. **The editor** (done 2026-12-03; see `docs/decisions.md`): CodeMirror 6 (chosen for features and Obsidian's feel, not size; Obsidian's editor is CodeMirror
   6 too) instead of the textarea. Write / Split / Preview modes; the viewer's rail (portrait, properties, tags,
   where it lives, who reads it) instead of the busy top section. Live preview in Write mode is decorations on the
   source (formatting marks hidden, math by Temml in the browser, images, `[[links]]` as chips); the Split and
   Preview panes stay the server's rendering. `[[` completes titles; pasting or dropping an image uploads it. The
   viewer preloads the editor when the note is editable. No Vim mode (not wanted).
2. **Markdown extensions, by registration** (done 2026-12-03; see `apps/numsgilco/CLAUDE.md`): one generic syntax so a new construct is a new file, not a parser
   change. `:::name args` … `:::` containers (more colons nest: `::::columns` holding `:::column`), Obsidian callouts
   (`> [!type] Title`), and named fences (` ```query `) for content that is not Markdown. Each construct: what
   it accepts (shared), how it renders (server, with a context for data), how it looks in the editor (optional).
   First ones: callouts, columns, infobox, aside, tabs. Left for later:
    - **Constructs with browser code** (a map's pan and zoom): the design is agreed and written in
      `apps/numsgilco/CLAUDE.md`, "Adding to the notes"; built with the first construct that needs it.
    - **Where a space keeps settings** such as a fantasy calendar (a note of its own, or a column on `spaces`):
      undecided.
3. **Queries** (done 2026-12-03; see `docs/decisions.md`): a Dataview subset in ` ```query ` blocks, list,
   table or cards. Left for later:
    - **Property names in the editor's query suggestions**: only keywords, built-in fields and tags today; the
      browser does not have the space's property names (a procedure listing them would).
    - **Highlighting the query language** in the editor (it shows as plain code).
    - **Each render with a query loads the space's visible notes** (one query per render): fine at a person's
      scale, worth caching or narrowing in SQL if spaces get big.
    - **`from [[Note]]` is the tree**, not Dataview's "notes linking to it"; a `links([[Note]])` source could add
      that.
    - **Scripting** (DataviewJS-like) in a sandbox, QuickJS-ng or similar: the user's idea, later.

### Notes app follow-ups

- **Private files served by the app**, for the MCP server's TAMS images first: a route that checks the session and
  `server/policies.ts`, then streams the file. They need a second R2 bucket with no public domain (everything in
  `numsgilco-r2` is public), so a second set of S3 variables or a second `S3Client`.
- **`[[Note#Section]]`** links to the note and shows the text as written; no heading anchors yet.
- **GM-only parts inside a shared note**: today a note is shared whole.
- **Attachments and code** (done 2026-12-03; see `docs/decisions.md`). Left for later: the editor does not color
  code inside fences (the rendered note does); languages without a Lezer grammar stay plain (`server/highlight.ts`);
  a text file over 256 KB shows as a card, not code.
- **Property templates** per kind of note (a character, a formula sheet).
- **Search is `ilike`** on title and body, fine for one person's notes; Postgres full-text search when it is not.
- **A whole space refetches on any change in it** (one `space:<id>` tag): cheap at a person's scale. With 2000
  notes, each edit sends every open page the whole tree again (365 KB of JSON, `bun run seed` to reproduce); a
  smaller tree query (no `visibility`, no `updatedAt`) or sending only what changed would cut it.
- **Moving a note in a big space** is a `<select>` of every note, indented by depth: usable at 2000, not pleasant.
  Drag and drop in the sidebar, or a searchable picker.
- **Branches open or closed are forgotten** on reload; localStorage per space would keep them.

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
  `dialog`, a recipe for the platform's modal `<dialog>`. Since 2026-12-04 there are `Menu` (a dropdown, a
  `popover` placed under its button by script) and `CommandPalette` (a modal `<dialog>` with a combobox), both on
  the `menu` recipe. Tooltips, tabs, toasts and general comboboxes do not exist yet. Even `toggleSwitch` is only a
  style; the page handles the click. Components live in `packages/design/components/`. Icons are `@lucide/solid`
  (its Solid 2 package); the three hand-drawn ones in `icons.tsx` predate it and could move to Lucide.
- **`Menu` and `CommandPalette` place and search by script**: CSS anchor positioning would place the menu without
  measuring; browser support not checked. The palette's ids are fixed (`palette`,
  `palette-input`...), so a page holds one.
- **A separate component package** (`@numsgil/ui`, a Panda design system extending `@numsgil/design`) once there are
  enough components to justify it. Panda supports design systems that extend each other; not tried.
- **Leaning toward platform primitives, built as they are needed** rather than as a full kit up front.
  `<dialog>` with `showModal()` gives focus trapping, Escape and a backdrop. The `popover` attribute gives light
  dismiss and the top layer. CSS anchor positioning places menus and tooltips. Each piece is a small Solid component
  with a recipe for its look. The alternative is a headless library skinned with recipes, but most target Solid 1:
  check one against Solid 2 before relying on it.
- **Portals are probably unneeded.** Solid 2 has `<Portal mount?>` (`@solidjs/web`), but `<dialog>` and `popover`
  render in the top layer, which already escapes `overflow` and `z-index`.

## Auth follow-ups

- **Discord login: built** (2026-12-04): `createDiscordLogin` in `packages/framework/auth/discord/`, the fake in
  `/testing`, numsgil.co logs in with it only (`apps/numsgilco/tests/login.test.ts`). Still open:
    - **Tried against the real Discord in dev** (2026-12-04): the first login worked, `prompt=none` included, and
      made the admin. Production (its redirect URI, `Secure` cookies) is still untried.
    - **No renaming**: the username is Discord's at the first login, for good.
    - **The Discord access token is dropped** after reading the account, never revoked or stored. Fine while only
      `identify` is used.
    - **The testbed does not mount it**: its tests are numsgil.co's. A framework change to it is checked there.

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
- **`@numsgil/framework/router/route.ts` shares its name with pages' `route.ts`.** Possibly confusing when reading; a rename
  (`define.ts`?) was suggested but not decided.
