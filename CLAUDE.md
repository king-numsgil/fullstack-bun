# Working in fullstack-bun

This is an **experiment**: a lightweight fullstack TypeScript framework for personal projects, built on Bun and Solid 2.
There is no roadmap. Most sessions are brainstorming, research and spikes, so expect to compare options and measure
things before building them.

The repository is a Bun workspace. This file covers how to work and how apps use the framework and the design
system. The framework's internals and the Bun gotchas behind them are in `packages/framework/CLAUDE.md`, the design
system's in `packages/design/CLAUDE.md`, the testbed's tests in `apps/testbed/CLAUDE.md`, the notes app's in
`apps/numsgilco/CLAUDE.md`. Each loads when its folder is touched.

## Ground rules

- **Bun does everything.** Runtime, package manager, dev server, bundler, tests (`bun test` + `Bun.WebView`), type
  checking (`bun check`) and formatting (`bun fmt`). Do not add Vite, Babel, Playwright, tsc, Prettier or ESLint. If
  Bun cannot do something, say so and discuss before reaching for another tool.
- **Solid 2, not Solid 1.** Much of what you remember about Solid is 1.x and wrong here (`createResource`,
  `Suspense`, `ErrorBoundary`, `babel-preset-solid`, `<Context.Provider>`). Solid 2 has async memos, `<Loading>`,
  `<Errored>`, `refresh()`, and `<Context value>`. When unsure, read the installed types under
  `apps/testbed/node_modules/solid-js/types` and `node_modules/.bun/@solidjs+signals@*/` (`dist/types`), not memory.
- **Check installed versions over memory** for Bun too: `apps/testbed/node_modules/@types/bun` leads to `bun-types`,
  whose `docs/**/*.mdx` and `bun.d.ts` (in `node_modules/.bun/bun-types@*/`) document exactly the Bun in use.
- **WebStorm's tools, when connected** (`mcp__webstorm__*`). Use `search_symbol`, `get_symbol_info` and
  `analyze_calls` to find definitions and usages across packages (they resolve `@/` aliases, entries and re-exports),
  `rename_refactoring` for renames that cross files, and `get_file_problems` for quick feedback on a file you just edited.
  They do not see names made from paths: moving a procedure still needs `bun run codegen` and a search for its string
  key (`"todos.add"`). `bun check` decides when WebStorm disagrees. Do not use `reformat_file` or `optimize_imports`
  (`bun fmt` formats) or the tools that duplicate your own (file reads and edits, search, terminal, git). The
  `numsgilco@tunnel` data source is the live numsgil.co database, marked read-only in the IDE: query it with
  `execute_sql_query` and `preview_table_data`; it accepts no writes. It goes through an SSH tunnel the user opens by
  hand: when a query on it fails to connect, ask the user to open the tunnel rather than debugging the connection.
- **Measure claims about performance.** Loading behavior was decided with `Bun.WebView` probes under simulated
  latency (`view.cdp("Network.emulateNetworkConditions", ...)`); on localhost everything looks instant.
- **Spikes live in `.spike-*/` folders** at the root, with a throwaway server or script driven by `Bun.WebView`. Delete
  them once a decision is made. One-off probe scripts belong in the session scratchpad, not the repo.
- **Questions get answers, not patches.** When the user asks how or why, investigate and answer; offer changes rather
  than making them. Design choices the user has not made should be raised, not settled silently.
- **Where things are written down.** CLAUDE.md files say how to work in the project. `README.md` is for people using
  the framework. Gaps, open questions and later work go in `TODO.md`; check it before building near one of its items.
  Decisions made with the user, and why, go in `docs/decisions.md`; read it before proposing to change one.

## Workspace

```
packages/framework/   @numsgil/framework, imported through its entries only (see below)
packages/design/      @numsgil/design: the Numsgil design system (a Panda design system) and shared components
apps/testbed/         The todo app: the framework's test bed and home of its tests
apps/numsgilco/       numsgil.co, the user's own app: notes in spaces, with [[links]], math and sharing
tsconfig.base.json    Compiler options; each package's tsconfig.json extends it
bunfig.toml           [fmt], and the dev plugins for the dev server (which runs from here); each app's
                      bunfig.toml repeats the plugins for its tests and adds the test preload
docs/, TODO.md        Decisions and open work, for the whole repo
```

- **Installs are isolated** (Bun's default for workspaces): a package can only import what its own package.json
  declares. When an import fails to resolve in one package but works in another, add the dependency there.
- **The framework's entries** are its whole public surface; any other path into it fails to resolve.

    | Entry                                       | Where   | What                                                |
    | ------------------------------------------- | ------- | --------------------------------------------------- |
    | `/router`                                   | browser | createRouter, Outlet, Link, route, RouteProps...    |
    | `/rpc/client`, `/rpc/solid`, `/auth/client` | browser | createRpcClient, createLiveQuery, createAuthClient  |
    | `/errors`, `/auth/roles`                    | both    | RpcError, ROLES, Role                               |
    | `/server`                                   | server  | createRpcServer, createProcedures, guard, chain,    |
    |                                             |         | createAuthRoutes, sessions, limiter, cache headers, |
    |                                             |         | createOriginCheck (for an app's own routes),        |
    |                                             |         | createOAuthServer, createMcpServer, importedFile,   |
    |                                             |         | createToolRunner, isPrivateAddress                  |
    | `/db`, `/testing`                           | server  | migrate, dev database, setRole; test databases and  |
    |                                             |         | the WebSocket wire format                           |
    | `/routes`, `/build`, `/plugins/*`           | tooling | generator, build, Bun plugins                       |

    Server and tooling entries map their `"browser"` export condition to a stub: a browser module importing one fails
    in the dev server and in the build, with an error naming the file. `import type` is always fine.

- **The design system** is a Panda design system: `bun run lib` in `packages/design/` (an app's `bun run design`)
  generates its `styled-system/` and `dist/panda/` (both git-ignored), and an app's `panda.config.ts` says
  `designSystem: "@numsgil/design"`. Apps import `@numsgil/design` (Logo, ThemeToggle, AppShell, Menu,
  CommandPalette, Toaster and toast(), applyStoredTheme, setTheme...) and `@numsgil/design/fonts`; icons come from `@lucide/solid`; recipes and `css()` still come from the app's own `@/styled-system/...`.
  The favicon links in an app's `index.html` name `@numsgil/design/assets/...` directly.
  Every text field, select and textarea in numsgil.co spreads `noAutofill` (`<input {...noAutofill} />`). Dashlane
  ignores it when a field's label or placeholder sounds personal ("Name", "Title" as in Mr): name fields with words
  it does not match ("Property", "Heading"; checked 2026-12-08 with the user's Dashlane).
- **Framework commands are package bins** (`numsgil-dev`, `numsgil-build`, `numsgil-routes`, `numsgil-migrate`,
  `numsgil-set-role`), called from an app's scripts. They run from the app's folder: `app/routes/`, `server/`,
  `db/migrations/`, `.data/` are all relative to it. The one exception is the hot server, which `numsgil-dev` starts
  from the workspace root so Bun watches every package, passing the app's folder as `NUMSGIL_APP_ROOT` and its `.env`
  files as `--env-file`.

## Commands

From the root, `bun run dev` runs the testbed and `bun run dev:numsgilco` the notes app (one at a time: both use
Postgres's port). `bun run test` and `bun run typecheck` cover both apps (typecheck checks the design system and the
framework first). Everything else runs from an app's folder (`apps/testbed/`, `apps/numsgilco/`):

| Command               | What it does                                                              |
| --------------------- | ------------------------------------------------------------------------- |
| `bun install`         | Install dependencies (from anywhere in the workspace)                     |
| `bun run dev`         | `numsgil-dev`: Postgres, design build, Panda watchers, `bun --hot`        |
| `bun run design`      | Build the design system (`panda lib` in `packages/design/`)               |
| `bun run codegen`     | Design system, Panda output, `numsgil-routes` (the two `*.gen.ts` files)  |
| `bun run test`        | Codegen, then every test (includes a production build into a temp folder) |
| `bun run typecheck`   | Codegen, then `bun check`                                                 |
| `bun run build`       | Production build into `dist/`                                             |
| `bun run start`       | Run the production build (from `dist/`)                                   |
| `bun run migrate`     | Apply `db/migrations/` to `DATABASE_URL` (production, at deploy time)     |
| `bun run set-role`    | `<username> <role>`: on `DATABASE_URL`, else the dev database             |
| `bun fmt --no-script` | Format with the `[fmt]` settings in the root `bunfig.toml`                |

`styled-system/` is generated by Panda and git-ignored. `app/routes.gen.ts` and `server/api.gen.ts` are generated
and **committed**; never edit them, change `app/routes/` and run `bun run codegen` (the dev server does it on its own).

## Code style

- Double quotes, 4-space indent, never `any` (use `unknown` and narrow). Run `bun fmt --no-script <files>` on every file
  you create or edit, then `bun run typecheck` and `bun run test` from the root.
- In an app, its own imports use the `@/` alias from the app's folder (`@/server/procedures.ts`), mapped in its
  `tsconfig.json`; Panda finds `@/styled-system/css` through `importMap`. The framework is always
  `@numsgil/framework/...`, never a relative path into `packages/`.
- Styling: the Numsgil design system (`@numsgil/design`), then `css()` / `cva()`, with
  `strictTokens` (style values must be its tokens). Prefer a recipe from `@/styled-system/recipes` over restyling a
  control by hand, and a component from `@numsgil/design` over rebuilding one. A component every app could use
  belongs in `packages/design/components/`. No Panda styled components: `jsxFramework` stays unset (its Solid output
  targets Solid 1).

## An app's layout

```
app/routes/               File-based routes: page.tsx, layout.tsx, route.ts (load, preload), error.tsx,
                          [param], [...rest], (group), _private; api/ holds one procedure per file,
                          _middleware.ts guards, (group) folders
app/routes.gen.ts         GENERATED route tree (route() calls)
app/router.ts             createRouter(routeTree): Router, Link, navigate, preload
app/rpc.ts                createRpcClient<typeof procedures>()
app/auth.ts               createAuthClient(rpc): signup, login, logout, changePassword
db/migrations/            0001_name.sql files, applied in number order
server/procedures.ts      AppContext (id, db, user, sessionId), createContext, builders (plain, authed, admin)
server/policies.ts        Who may see and change what, as SQL fragments and tag lists
server/api.gen.ts         GENERATED procedure tree
server.ts                 Bun.serve: RPC routes + WebSocket + SPA fallback; in dev, generates + watches routes
panda.config.ts           designSystem "@numsgil/design"; scans app/ (not app/routes/api/)
bunfig.toml               The framework's dev plugins (server-only, solid) and the test preload
```

## Using the framework

- **Procedures** are files in `app/routes/api/`, each `export default query(...)` or `mutation(...)`. Their place in
  the folder is their name: `api/todos/add.ts` is `rpc.api.todos.add()`, `/api/todos/add` over HTTP, and the key
  `"todos.add"` on the WebSocket and in `createLiveQuery`. Handlers never see a Request or socket, only `ctx`. In a
  definition, write `handler` before a `tags`/`invalidates` function that takes the result or `ctx`: TypeScript
  infers object literals left to right, and such a function written first makes the result `unknown`.
- **Middleware**: `_middleware.ts` in `app/routes/api/` guards its folder and below; `(group)` folders add no name.
  The folder is the runtime boundary: the generator wraps each procedure in `guard()` calls in `server/api.gen.ts`,
  outermost folder first, and `guard()` checks that each procedure gets the context it expects. It runs per call (both
  transports), before input validation. Several in one folder: `export default chain(a, b, ...)` (up to 6). Tag
  subscriptions are not calls, so middleware does not run on them.
- **Origin check**: built into `createRpcServer`. The WebSocket upgrade and every POST from a browser page on
  another origin are refused (`allowedOrigins` to extend); requests without an Origin header pass. Behind an HTTPS
  proxy, `PUBLIC_ORIGIN` is the site's address: every origin check allows it, and the Discord redirect and the OAuth
  URLs default to it (read when each is created). Apps never pass it around themselves.
- **Server-only code** (`app/routes/api/`, `server/`, the framework's server entries) must never reach the browser:
  the dev plugin rejects it, and the build fails if a browser chunk contains it. `import type` is always fine.
- **Invalidation** is tag-based: after any mutation (either transport), its tags are published, and
  `createLiveQuery` refetches with Solid's `refresh()`.
- **Pushing data**: `rpc.push(tag, data)` (from `createRpcServer`) sends any seroval value to the sockets that hear
  the tag, read with `rpc.onPush(tag, listener)` in the browser; for what changes too often to refetch (a streaming
  reply). Same rights as the tag's invalidations, nothing kept: keep a live query on the tag beside it.
- **Live subscriptions are server-side**: a live call (`{ live: true }`, sent by `createLiveQuery`) that succeeds
  subscribes its socket to the result's tags. Tags functions get `(input, result, ctx)`: scope tags per user where
  data is private (`todos:owner:<id>`, `todos:all` for admins).
- **Database**: PostgreSQL through `Bun.SQL`, raw tagged templates. Handlers use `ctx.db`; helpers take the database
  as their first argument (`store.add(db, title)`) so a caller can pass a transaction. Transactions are explicit
  (`ctx.db.begin`), never automatic. Name the row type on every query (`db<Todo[]>` before the template): Bun
  types rows as `any`. `startServer({ port, db })` takes the pool; production reads `DATABASE_URL` and never
  migrates. In dev and tests, a local Postgres (port 55432, cluster in the app's `.data/`) starts by itself.
- **Migrations**: `migrate(db, dir)` applies the framework's own migrations first (`users`, `passwords`,
  `sessions`, `oauth_tokens`, `discord_accounts`, `mcp_tasks`; recorded as `framework/<file>`), then the app's, each new file in its own
  transaction. An app's migrations never create the auth tables; they can reference `users` from their first one.
  Forward-only; never edit one that ran.
- **Auth**: username and password. `/auth/signup|login|logout|password` are HTTP routes (only HTTP can set the
  cookie), from `createAuthRoutes`; the browser calls them through `app/auth.ts`, which then `rpc.reconnect()`s.
  `createContext` reads the `session` cookie into `ctx.user` and `ctx.sessionId`. A socket keeps the context it
  opened with; `socketGroups` puts sockets in groups (`session:<id>`, `user:<id>`) and `disconnect(group)` closes a
  session's sockets when it ends. `(authed)/_middleware.ts` refuses calls without a user; procedures there use
  `authed.query/mutation` so `ctx.user` is non-null. Attempt limits are in memory (`startServer({ limiter })`). Expired sessions are deleted by
  `deleteExpiredSessions(db)`, which each app's `server.ts` runs daily with `Bun.cron` (not in tests).
- **Discord login**: `createDiscordLogin({ db, clientId, clientSecret, admins })` gives `GET /auth/discord` (the
  browser goes there through `loginWithDiscord(next)` from `/auth/client`) and its callback, which sets the same
  session cookie. A Discord account is one user, keyed by Discord's id in `discord_accounts`. numsgil.co logs in
  this way only (`createAuthRoutes({ passwords: false })` leaves just logout), dev and tests included: its tests log
  in through `startFakeDiscord()` from `/testing`. The testbed keeps passwords.
- **OAuth** (for MCP clients like Claude): `createOAuthServer({ db })` gives `{ routes, authenticate }`. The routes
  are the discovery documents and `/oauth/authorize|token|revoke`, plus a JSON API for the app's own consent page
  (`app/routes/oauth/consent/`, through `createOAuthConsent()` from `/auth/client`). Clients are known by their
  metadata document URL (no registration); PKCE S256 and `resource` are required; one scope, `mcp`. A grant is a
  `sessions` row of kind `oauth` (cookies never read one), with hashed tokens in `oauth_tokens`: access tokens last
  an hour, refresh tokens rotate and a reused one ends the grant. A password change ends grants; a browser logout
  does not. `authenticate(request)` turns a Bearer token into the session, or the 401 that tells the client where
  to sign in. `listGrants` / `revokeGrant` are for a "connected apps" page.
- **MCP tools**: a procedure with a `tool: { description, name?, annotations?, text? }` option is also an MCP tool
  (`content?` instead of `text?` answers with text and image blocks).
  `createMcpServer({ name, version, instructions, procedures, authenticate: oauth.authenticate, context, invalidate:
rpc.invalidate })` serves them at `/mcp` (SDK `createMcpHandler`: protocol 2026-07-28 and the 2025 fallback,
  stateless). A call runs through the same core as the other transports (`transport: "mcp"` in `CallInfo`):
  middleware, validation, handler, then the mutation's invalidations. RpcErrors become `isError` text for the model;
  an unknown tool is a protocol error. `context` gets each call's `McpCall` as its third argument (`progress()`,
  a `signal` aborted when the client cancels or hangs up, the client's `_meta` envelope); numsgil.co puts it in
  `ctx.mcp`. A tool with `tool.task: true` runs as an MCP task (2026 tasks extension) for clients that declare
  them, when `createMcpServer({ tasks: { db, owner, restore } })` turns tasks on: answered at once, polled with
  `tasks/get`, past Claude's 230 s limit on a call. Tasks are rows of `mcp_tasks`; `mcp.resumeTasks()` at startup
  runs again, as their owner (`oauth.restoreSession`), those a previous process left working, with the state their
  handler saved (`ctx.mcp.saveState`, read back as `ctx.mcp.state`); `tool.task: { resume: false }` fails them
  instead. `deleteExpiredTasks(db)` runs daily. `createToolRunner({ procedures, invalidate })` gives the same tools
  to the app's own code (`tools`, and `call(name, ctx, args)` with a context it builds, `transport: "tool"`), for a
  model the server talks to itself (numsgil.co's chat). The input schema goes out as JSON Schema (Standard JSON Schema, zod 4), so
  `.describe()` every field. Setup mistakes (duplicate names, non-object inputs) throw at startup. Tests get tokens
  from `grantAccessToken` (`/testing`) and use `@modelcontextprotocol/client`, pinned to `2026-07-28`.
- **Authorization**: `(authed)/(admin)/_middleware.ts` (an `authed.middleware`) requires `role === "admin"`; the
  `admin` builder types it. Row rules live in `server/policies.ts` and go inside the SQL as fragments
  (`todosVisibleTo`); what a caller may not see is NOT_FOUND. Roles: `@numsgil/framework/auth/roles` and the
  `users.role` check, changed with `bun run set-role`.
- **Wire format**: the WebSocket carries seroval trees (Dates, Maps... survive). HTTP is plain JSON unless the
  client asks for `application/vnd.seroval+json`.
- **Route folders**: `route.ts` and `error.tsx` always belong to `page.tsx`; layouts have no loader. A folder with
  `layout.tsx` makes a shell whose children (page.tsx as `""`, plus child folders) replace each other in its outlet.
  A folder with only `page.tsx` and child folders makes a `page: true` route: it matches its own URL with an empty
  outlet (`<Outlet empty>`), and its children render inside it. Such a page must render `<Outlet />`; the generator
  checks the transpiled page source and fails otherwise (an outlet rendered by another file's component is not seen).
- **Route params**: `RouteProps<P>` and `LoadArgs<P>` take the page's whole URL pattern (`"/todos/:id"`), parents
  included. A wrong param name fails `bun check` (reported in `app/routes.gen.ts`, at the route).
- **Links**: `<Link href class id title aria-label current>`, nothing else (other hyphenated attributes type-check
  but are dropped). It marks itself `aria-current="page"` on its exact URL; `current` overrides that (a space's link
  while one of its notes is open).
- **Leaving a page**: `beforeLeave(allow)` (from `createRouter`) registers a check for the calling component's
  lifetime, asked before every navigation (links, `navigate`, Back and Forward; a refused popstate pushes the page
  back). The editor uses it for unsaved changes, with a `beforeunload` listener for the tab. Tested through
  numsgil.co's editor (`apps/numsgilco/tests/browser.test.ts`). A page stays mounted when only its params change:
  key what must start over.
- **Preloading**: routes with children download when idle, the others on hover/focus; the build preloads the "/"
  page from the HTML.
- **Scrolling**: a navigation starts at the top; Back, Forward and a reload return to where the page was, once it has
  rendered (`navigate(href, { replace: true })` keeps the current position). Only the window's scroll is kept, not
  an inner panel's.
- **Head tags**: `@solidjs/meta` components (`<Title>`, `<Meta>`...) inside pages, no provider. The most recently
  mounted tag wins and the previous one returns on unmount. They are set in the browser only: link previews see
  `app/index.html`'s static head.
- **Design system**: its tokens are the only ones (no preset-panda). Colors are semantic tokens with a dark base and
  a `_light` value; `_light` / `_dark` are block conditions. Plain elements are already styled like the recipes, so
  recipes only add variants. `/styleguide` (`apps/testbed/app/routes/styleguide/`) renders every piece; keep it in
  step when adding one to the design system.
- **Dev watching**: every package hot-reloads in dev: the app, a design component (code and styles), and the
  framework (browser code through HMR, server code through `bun --hot`).
