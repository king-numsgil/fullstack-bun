# Decisions

Choices made with the project's owner, with the reasons known at the time. How the resulting pieces work is in
`CLAUDE.md` ("How the pieces fit"); gaps and open questions are in `TODO.md`.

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

## Head tags: @solidjs/meta components inside pages

Pages render `<Title>`, `<Meta>`... where they need them. Solid 2 does the work (`useHead` in `@solidjs/web`, no
provider): the most recently mounted tag wins and the previous one comes back when it unmounts. In an SPA this is
browser-only, so link previews see only `app/index.html`'s static head (see `TODO.md`).
