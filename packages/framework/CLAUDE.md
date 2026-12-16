# Working on @numsgil/framework

The framework's internals. How apps use it is in the root `CLAUDE.md`; its tests live in `apps/testbed/tests/`
(see `apps/testbed/CLAUDE.md`), so check changes with `bun run typecheck` and `bun run test` from the root.

## Rules for this package

- **It never imports app code.** Its own modules import each other with relative paths. Generated app code imports
  it as `@numsgil/framework/...` (written by `routes/pages.ts` and `routes/api.ts`).
- **No build step**: `exports` maps each entry to a `.ts` file, and Bun runs them as they are.
- **`exports` is the public surface.** Browser entries point at a module (`./router` → `router/router.tsx`).
  Server and tooling entries are `{ "browser": "./browser-stub.ts", "default": ... }`, grouped into barrel files at
  the root (`server.ts`, `db.ts`, `testing.ts`, `routes.ts`) that name each export, so helpers stay private. A new
  module apps need goes into a barrel or gets an entry; `plugins/server-only.ts` reads the server-only list from
  package.json, so nothing else needs updating.
- **How a browser import of a server entry fails**: the dev plugin's `onResolve` throws, naming the importer. In the
  build (no plugin, since one `Bun.build` bundles both sides), named imports fail because the stub exports
  nothing and `build.ts` rewrites that error; namespace or side-effect imports bundle the stub, and `build.ts` fails
  on it in a browser chunk. The stub's own `throw` is the last line. `bun check` does not use the `browser`
  condition, so type checking does not catch it.
- **Paths are the app's**: `app/routes/`, `server/`, `db/migrations/`, `.data/postgres` resolve against `appRoot()`
  (`app-root.ts`): `NUMSGIL_APP_ROOT` when set, else the current directory. Every command runs from the app's folder
  except the hot server, which `dev.ts` starts from the workspace root (Bun only watches the folder it runs in) with
  that variable set. A new default path in the app goes through `appRoot()`, never `process.cwd()` or this package's
  folder.
- **Dependencies**: what the framework imports must be in this package.json. `solid-js` and `@solidjs/web` are peer
  dependencies (one copy, the app's), also dev dependencies for `bun check` here. Styling is not the framework's: the
  design system is `packages/design/`.
- **Doc comments on exports are written for humans**: what it does, when to use it, what surprises it has. Keep them
  that way when changing behavior.
- **New commands** are files with `#!/usr/bin/env bun` and an `import.meta.main` block, listed under `bin`.

## Layout

```
routes/                 The route generator: generate.ts (generateRoutes, numsgil-routes), pages.ts, api.ts, watch.ts
router/                 Router: router.tsx (createRouter, re-exports the rest), route.ts (route() and its
                        types), outlet.tsx, preload.ts, paths.ts
rpc/                    Procedure tree, server (HTTP + WebSocket), client, live queries, seroval codec
db/                     local.ts (local Postgres: initdb, pg_ctl), migrate.ts (numsgil-migrate), dev.ts (dev
                        server's database), testing.ts (a database per test file), migrations/ (the framework's
                        own: auth and OAuth tables, applied before the app's as framework/<file>)
auth/                   routes.ts (/auth/* HTTP routes), sessions.ts, credentials.ts, limiter.ts, roles.ts,
                        set-role.ts (numsgil-set-role), client.ts (browser, consent page helper included)
auth/discord/           Logging in through Discord: login.ts (createDiscordLogin, the app as Discord's OAuth
                        client), fake.ts (startFakeDiscord, for tests; exported from /testing)
auth/oauth/             The OAuth 2.1 authorization server: routes.ts (createOAuthServer), grants.ts (grants and
                        tokens in the database), clients.ts (client metadata documents, SSRF guard),
                        protocol.ts (errors, canonical URLs, redirect matching, PKCE), testing.ts
                        (grantAccessToken, exported from /testing)
mcp/server.ts           createMcpServer: procedures with a `tool` option as MCP tools, through the SDK's
                        createMcpHandler (a low-level Server per request), behind authenticate()
mcp/tasks.ts            MCP tasks (2026 extension): the store over `mcp_tasks`, the process's runner id,
                        tasks/get|cancel's params, and whether a request's envelope declares them
dev.ts                  numsgil-dev: starts Postgres, builds the design system, starts the app's dev:design and
                        dev:css watchers and the hot server (from the workspace root), stops them all on Ctrl+C
app-root.ts             appRoot(): the app's folder, for every default app path
plugins/solid.ts        Bun plugin: Solid 2 compiler + hot refresh adapter
plugins/server-only.ts  Dev guard: browser bundles may not load app/routes/api/, server/ or server entries
server.ts, db.ts,       Barrels behind the server entries (/server, /db, /testing, /routes)
testing.ts, routes.ts
browser-stub.ts         What browser bundles get for server entries
build.ts                numsgil-build: server-only check, "/" modulepreload written into the HTML
cache.ts                Cache-Control for prebuilt HTML routes
assets.ts               importedFile: serves a file server code imported (a manifest's icons), in dev and built
```

## Internals

- **Middleware**: builders (`createProcedures<Ctx>()`) only carry types; `guard()` and `createRpcServer`'s
  `ProcedureTreeFor<Ctx>` check that each procedure gets the context it expects. `chain()` has typed overloads.
- **Invalidation** lives in the server core and goes through Bun pub/sub. Clients only send `unsub`; there is no
  `sub`. `push(tag, data)` publishes on the same topic, so it reaches exactly the sockets that hear the tag's
  invalidations; the client sends `unsub` for a tag only once neither an invalidation nor a push listener needs it.
- **Local Postgres** (dev and tests): binaries from `@embedded-postgres/<platform>` (optional dependencies, one per
  platform; the `embedded-postgres` package itself is never used), cluster in `.data/postgres`, port 55432,
  `fsync=off`, started and stopped with `pg_ctl` and reused when already running (a reused one keeps the settings it
  started with). Bun skips the packages' postinstall, so `local.ts` creates the `.so`/`.dylib` links it would have.
  Started on a hidden console (Windows) or in its own session (`pg_ctl` calls `setsid` on Linux and macOS), it
  outlives a killed parent and ignores Ctrl+C; only `stop()` ends it. Log: `.data/postgres.log`. `numsgil-dev`
  starts it, builds the design system (the app's `design` script), then starts the Panda watchers and the hot server,
  and on Ctrl+C stops them and then Postgres; the server (which reuses it) creates the `app` database and migrates
  before serving. Every Ctrl+C waits for that clean shutdown: there is no "press again to give up".
- **Sessions**: the `sessions` row is keyed by the SHA-256 of the cookie's token. OAuth grants are rows of kind
  `oauth` whose id is random (no token derives from it); `readSession` only reads kind `browser`, so neither kind of
  credential works as the other.
- **OAuth state**: pending consents (10 min) and codes (60 s) are in-memory maps in `createOAuthServer`, swept when
  a new one is added; a code is deleted on its first exchange attempt, even a failed one. Client documents are cached
  5 minutes per resolver. A refresh locks its token row (`for update`), so two concurrent refreshes cannot both win.
- **Migrations** run under an advisory lock, each with its `_migrations` row in the same transaction.
- **Roles** (`auth/roles.ts`) are shared with the browser: keep that file free of server code.
- **MCP**: `createMcpHandler` calls a factory per request with only `authInfo` and the request; the caller
  `authenticate()` found travels as an id in `authInfo.extra`, looked up in a map that lives for that request. The
  factory builds a low-level `Server` (not `McpServer`): `tools/list` answers the prebuilt list, and `tools/call`
  goes through `runProcedure`, so the SDK never validates arguments. The SDK answers 2025-era requests as SSE.
  Tasks: the SDK has no runtime for the 2026 extension but lets `tools/call` return `resultType: "task"` and
  registers `tasks/get|cancel` as custom methods (with a Standard Schema for params). A task's procedure runs after
  the request is answered, with a context built from that request and the task's own abort signal. Each task row
  names its `runner`, a random id per process kept on `globalThis` (so `bun --hot`, whose old code still runs its
  tasks, does not take them over); `resumeTasks` claims the working rows of other runners in one `update`. One
  server process per database: two live ones would take each other's tasks. `tasks/cancel` marks the row and
  aborts the work only in the process running it. jsonb parameters go in as `${JSON.stringify(x)}::text::jsonb`:
  with a bare `::jsonb` cast, Bun encodes the JSON text again and a string is stored.
- **Router**: the root route is bundled with the app, every other route is lazy. On every navigation the router
  starts the whole matched chain's chunks and loaders at once (no per-level waterfall). The build adds a
  `modulepreload` for the "/" page to the HTML, so the server needs no route manifest.
- **Route params**: the generator writes a type-only `fullPath` on every `route()`, and the component and loader are
  checked against it.
- **Scroll** (`router/scroll.ts`): `history.scrollRestoration` is manual. Each history entry carries a key in its
  state; a scroll listener (and `leave()`, called before the history changes, since the last scroll event may not
  have been dispatched yet) records the window's position per key. A push starts at the top; popstate scrolls back on
  every animation frame until the page reached the position and stopped growing for 300 ms, the reader scrolls
  (wheel, touch, key, pointer), or 4 s pass. Back to the top (an entry never scrolled, or one from outside the
  router) scrolls once and stops: looping there fought whatever scrolled next, which made a router test flaky. Positions go to sessionStorage on `pagehide`, so a reload keeps them.
  Entries pushed from outside the router (no key) get one when reached.

## Bun and TypeScript gotchas we hit

- `Bun.build` throws on failure unless given `throw: false`; `build.ts` passes it so it can explain errors.
- Both the dev server and `Bun.build` resolve the `"browser"` export condition for browser code (HTML imports
  included) and `"default"` for the server; checked with a probe on 1.4.5. A `"browser": null` entry also fails at
  bundle time, but Bun's message ("Maybe you need to bun install?") misleads, hence the stub.
- `[serve.static] plugins` in `bunfig.toml` apply to the dev server only; the `bun build` CLI ignores them, hence
  `build.ts`. Plugins cannot tell browser from server modules in one `Bun.build`, hence the post-build server-only
  check.
- Bun 1.4.5's dev server and `bun --hot` only watch files under the working directory: they warn "not in the
  project directory and will not be watched" for every file outside it. Hence the hot server runs from the workspace
  root. Bun then reads the root's `bunfig.toml` (its plugins) and the root's `.env` files, so `dev.ts` passes the
  app's with `--env-file` (which replaces the default lookup). The app's `tsconfig.json` still applies: Bun uses the
  one nearest each file.
- Bun 1.4.5's dev server does not watch folders created after it started: new routes appear (the generated tree
  changes), but edits inside the new folder need a restart. Bumping a file's mtime does not trigger a rebuild either.
- Bun resolves workspace symlinks to real paths: plugins see `packages/framework/...`, not `node_modules/...`, which
  is why the Solid plugin (it skips `node_modules`) compiles the framework's `.tsx`.
- Prebuilt servers resolve their asset manifest against the **process cwd**: run them from `dist/`
  (`bun run start`). Relative asset URLs break SPA deep links, hence `publicPath: "/"`. Rewriting
  `dist/app/index.html` after the build is safe: the server serves the file as rewritten, and its ETag still works.
- A file imported by server code (`import icon from "./icon.png"`) is its source path in dev, but in the build the
  URL of a hashed copy beside `server.js` (`"/icon-a1b2c3.png"`, from `publicPath`) that nothing serves:
  `importedFile` (`assets.ts`) serves it either way. Bun's HTML bundler resolves every local `<link href>` as a
  file, `/manifest.webmanifest` included, and fails when it is a server route: link those from script.
- `Bun.serve` closes a connection after 10 s without data (`idleTimeout`, at most 255), a streamed answer's quiet
  spells included: an MCP call that sent one progress report was cut at the next 10 s pause. `/mcp` turns it off
  per request (`server.timeout(request, 0)`); any other long stream must too.
- Browser code may read `process.env.NODE_ENV`: Bun writes the value in at bundling, `"development"` in the dev
  server and `"production"` in the build (`define`); `process` itself does not exist there (measured on 1.4.5).
- Bun's HTML bundler ignores `<link rel="modulepreload">` in source HTML, and a second `<script>` is merged into the
  entry (leaving a stub chunk), so preloads are written into the built HTML instead.
- In a metafile, chunks created by `import()` also carry `entryPoint`; compare against the HTML's script src instead.
- CSS modules crash Bun 1.4.5's dev server when HMR is on (`import_x_module is not defined`). Plain CSS is fine.
- Bun only allows `import.meta.hot.<api>()` called directly; the Solid plugin rewrites solid-refresh's output for that.
- Solid hot refresh remounts the edited component, so its local signals reset; state in modules survives.
- Inline nested `route()` calls need `NoInfer` on `route()`'s return type, or TypeScript infers leaf children from
  context and every href type collapses to `never`.
- The procedure builders use `NoInfer` on `tags`/`invalidates`, which is not enough on its own: `handler` must come
  first in the object literal (see the root CLAUDE.md).
- A prebuilt `tool` value (an app helper's return, not a literal) is checked before the handler's result is
  inferred, against `unknown`: `ToolOption.text` is a method so it is compared bivariantly. As a property, every
  such procedure failed to type-check.
- `createLiveQuery` needs `const K`: its key constraint depends on `R`, inferred in the same call, and without
  `const` the key widens to every query at once.
- Never let `embedded-postgres` start or stop the server on Windows: its `stop()` runs `taskkill /f /t` and resolves
  as soon as the postmaster dies, so a PG18 `io_worker` child can outlive it and block the next start.
  `pg_ctl stop` in fast mode shuts down cleanly. Its exit hook would also `taskkill` at exit: depend on the platform
  packages only.
- `pg_ctl start` on Windows: the server inherits pg_ctl's stdout/stderr and keeps them open, so reading them hangs
  forever. Spawn it with output ignored and read `.data/postgres.log` instead. Keep that log outside the data
  directory: crash recovery fsyncs every file there, gets a sharing violation on the open log, and retries for 30 s.
- Spawning `pg_ctl start` on Windows: `windowsHide: true` puts it (and the server) on a hidden console, out of
  Ctrl+C's reach. `detached: true` does too, but the `cmd` pg_ctl starts the server through then opens a visible
  console window. Either way the server outlives a killed Bun: its job object lets grandchildren break away.
  `bun run --parallel` did not pass Ctrl+C on, hence `dev.ts`.
- On Linux, one Ctrl+C reaches `numsgil-dev` twice in the same millisecond: from the terminal (the whole foreground
  process group) and forwarded by `bun run`. A SIGINT handler must be idempotent, and "a second Ctrl+C means
  something else" cannot work there.
- `Bun.spawn(...).kill("SIGINT")` on Windows terminates the child without running its SIGINT handler (exit 130).
  A real Ctrl+C needs `GenerateConsoleCtrlEvent` from a process attached to the target's console, and the target
  must be started with Ctrl+C enabled (`SetConsoleCtrlHandler(NULL, FALSE)` first): Claude Code's shell starts
  processes with it ignored, and children inherit that.
- A memo that returns a new array on every change re-runs everything reading it; the router reads `loaders()`
  inside each level's `definition` memo, whose value only changes with that level's route.
