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
- **Paths are the app's, relative to the current directory**: `app/routes/`, `server/`, `db/migrations/`,
  `.data/postgres`, `dist/`, `server.ts`. Every command runs from the app's folder. Keep it that way rather than
  resolving anything against this package's folder.
- **Dependencies**: what the framework imports must be in this package.json. `solid-js`, `@solidjs/web` and
  `@pandacss/dev` are peer dependencies (one copy, the app's), also dev dependencies for `bun check` here.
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
                        server's database), testing.ts (a database per test file)
design/                 Numsgil design system: preset.ts (assembles it), tokens.ts, colors.ts, type.ts,
                        conditions.ts (light/dark), keyframes.ts, global.ts (plain elements), recipes/ (one per
                        file), fonts.ts, theme.ts (browser toggle), crown.tsx (the mark)
auth/                   routes.ts (/auth/* HTTP routes), sessions.ts, credentials.ts, limiter.ts, roles.ts,
                        set-role.ts (numsgil-set-role), client.ts (browser)
dev.ts                  numsgil-dev: starts Postgres and both watchers, stops them all on Ctrl+C
plugins/solid.ts        Bun plugin: Solid 2 compiler + hot refresh adapter
plugins/server-only.ts  Dev guard: browser bundles may not load app/routes/api/, server/ or server entries
server.ts, db.ts,       Barrels behind the server entries (/server, /db, /testing, /routes)
testing.ts, routes.ts
browser-stub.ts         What browser bundles get for server entries
build.ts                numsgil-build: server-only check, "/" modulepreload written into the HTML
cache.ts                Cache-Control for prebuilt HTML routes
```

## Internals

- **Middleware**: builders (`createProcedures<Ctx>()`) only carry types; `guard()` and `createRpcServer`'s
  `ProcedureTreeFor<Ctx>` check that each procedure gets the context it expects. `chain()` has typed overloads.
- **Invalidation** lives in the server core and goes through Bun pub/sub. Clients only send `unsub`; there is no
  `sub`.
- **Local Postgres** (dev and tests): binaries from `@embedded-postgres/<platform>` (optional dependencies, one per
  platform; the `embedded-postgres` package itself is never used), cluster in `.data/postgres`, port 55432, started
  and stopped with `pg_ctl` and reused when already running. Started on a hidden console, it outlives a killed parent
  and ignores Ctrl+C; only `stop()` ends it. Log: `.data/postgres.log`. `numsgil-dev` starts it, then the Panda
  watcher and the hot server, and on Ctrl+C stops them and then Postgres; the server (which reuses it) creates the
  `app` database and migrates before serving.
- **Sessions**: the `sessions` row is keyed by the SHA-256 of the cookie's token.
- **Migrations** run under an advisory lock, each with its `_migrations` row in the same transaction.
- **Roles** (`auth/roles.ts`) are shared with the browser: keep that file free of server code.
- **Router**: the root route is bundled with the app, every other route is lazy. On every navigation the router
  starts the whole matched chain's chunks and loaders at once (no per-level waterfall). The build adds a
  `modulepreload` for the "/" page to the HTML, so the server needs no route manifest.
- **Route params**: the generator writes a type-only `fullPath` on every `route()`, and the component and loader are
  checked against it.
- **Design system**: `design/preset.ts` replaces `preset-panda` (only `preset-base` stays). `_light` / `_dark` mean
  an explicit `data-theme` on `<html>`, or the OS when no attribute contradicts it. `globalCss` styles plain elements
  with the same style objects as the `button` recipe and inputs. The framework styles only through the preset, so
  Panda does not scan this package.

## Bun and TypeScript gotchas we hit

- `Bun.build` throws on failure unless given `throw: false`; `build.ts` passes it so it can explain errors.
- Both the dev server and `Bun.build` resolve the `"browser"` export condition for browser code (HTML imports
  included) and `"default"` for the server; checked with a probe on 1.4.5. A `"browser": null` entry also fails at
  bundle time, but Bun's message ("Maybe you need to bun install?") misleads, hence the stub.
- `[serve.static] plugins` in `bunfig.toml` apply to the dev server only; the `bun build` CLI ignores them, hence
  `build.ts`. Plugins cannot tell browser from server modules in one `Bun.build`, hence the post-build server-only
  check.
- Bun 1.4.5's dev server only watches files under its working directory (the app's folder): it warns "not in the
  project directory and will not be watched" for every framework file a page imports. Framework edits need a dev
  server restart.
- Bun 1.4.5's dev server does not watch folders created after it started: new routes appear (the generated tree
  changes), but edits inside the new folder need a restart. Bumping a file's mtime does not trigger a rebuild either.
- Bun resolves workspace symlinks to real paths: plugins see `packages/framework/...`, not `node_modules/...`, which
  is why the Solid plugin (it skips `node_modules`) compiles the framework's `.tsx`.
- Prebuilt servers resolve their asset manifest against the **process cwd**: run them from `dist/`
  (`bun run start`). Relative asset URLs break SPA deep links, hence `publicPath: "/"`. Rewriting
  `dist/app/index.html` after the build is safe: the server serves the file as rewritten, and its ETag still works.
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
- `Bun.spawn(...).kill("SIGINT")` on Windows terminates the child without running its SIGINT handler (exit 130).
  A real Ctrl+C needs `GenerateConsoleCtrlEvent` from a process attached to the target's console, and the target
  must be started with Ctrl+C enabled (`SetConsoleCtrlHandler(NULL, FALSE)` first): Claude Code's shell starts
  processes with it ignored, and children inherit that.
- Panda checks token names in `css()` calls but not inside the config (recipes, `globalCss`, text styles): a typo
  there is emitted as a raw CSS value. Grep the app's `styled-system/styles.css` after changing them.
- `clip-path` (the buttons' cut corner) clips outlines too: focus rings on clipped elements use a negative
  `outlineOffset`.
- A memo that returns a new array on every change re-runs everything reading it; the router reads `loaders()`
  inside each level's `definition` memo, whose value only changes with that level's route.
