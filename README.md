# fullstack-bun

A small fullstack TypeScript framework for personal projects: one codebase for the frontend and the backend, built
on [Bun](https://bun.com) and [Solid 2](https://www.solidjs.com).

> **Status: experiment.** This is a playground for ideas, not a released framework. APIs change freely, and some
> things are missing (see [Limits](#limits)).

## What you get

- **Solid 2 for the UI**, compiled by Solid's native compiler through a small Bun plugin. No Vite, no Babel.
- **Backend functions you call like local functions.** Define a procedure once on the server; call it from the browser
  with full type checking, over a single WebSocket. The same procedure is also a plain HTTP endpoint, for curl,
  scripts and webhooks.
- **Live data.** Mutations announce what they changed; every open tab showing affected data refreshes it by itself,
  whether the change came from that tab, another tab, or an HTTP request.
- **A typed router** with nested layouts, loaders, per-route error screens and lazy-loaded pages. Links to routes that
  do not exist fail type checking.
- **Panda CSS** for styling, with design tokens checked at type-check time.
- **Bun for everything else**: dev server with hot reload, production build, tests in a real headless browser, type
  checking and formatting.

## Quick start

```bash
bun install
bun run dev
```

Open http://localhost:3000. Edit a file in `app/` and the page updates without reloading.

| Command             | What it does                                |
| ------------------- | ------------------------------------------- |
| `bun run dev`       | Development server with hot reload          |
| `bun run test`      | All tests, including browser tests          |
| `bun run typecheck` | Type checking                               |
| `bun fmt`           | Format the code (settings in `bunfig.toml`) |
| `bun run build`     | Production build into `dist/`               |
| `bun run start`     | Run the production build                    |

## How it works, by example

The repository contains a small todo app that uses every feature. The snippets below come from it, slightly
simplified.

### 1. Write backend procedures

`server/api.ts` holds the backend. A **query** reads data; a **mutation** changes it. Inputs are validated with a
schema (here [valibot](https://valibot.dev)) before your code runs.

```ts
const { query, mutation } = createProcedures<AppContext>();

export const procedures = {
    listTodos: query({
        namespace: "todos",
        name: "list",
        tags: ["todos"], // what this result depends on
        handler: () => todos,
    }),

    addTodo: mutation({
        namespace: "todos",
        name: "add",
        input: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
        invalidates: ["todos"], // what this changes
        handler: (ctx, input) => createTodo(input.title),
    }),
};
```

To fail on purpose, throw an `RpcError` with a code such as `NOT_FOUND`; the caller receives that code.

### 2. Call them from the browser

`app/rpc.ts` creates one client for the app. It only imports the procedures' _types_, so no server code reaches the
browser.

```ts
import type { procedures } from "../server/api.ts";
export const rpc = createRpcClient<typeof procedures>();
```

Calls are checked: a missing `title` or a misspelled procedure name is a type error.

```ts
const todo = await rpc.api.addTodo({ title: "milk" });
```

### 3. Show live data

`createLiveQuery` calls a query and keeps the result current. When `addTodo` runs anywhere, every list showing
`listTodos` refreshes, because their tags match.

```tsx
const todos = createLiveQuery(rpc, "listTodos");

<Loading fallback={<p>Loading…</p>}>
    <For each={todos()}>{(todo) => <li>{todo.title}</li>}</For>
</Loading>;
```

Values like `Date` arrive as real `Date`s in the browser, not strings.

### 4. Use the same procedures over HTTP

Every procedure is also an HTTP endpoint at `/api/<namespace>/<name>`:

```bash
curl http://localhost:3000/api/todos/list
curl -X POST http://localhost:3000/api/todos/add -d '{"title": "eggs"}'
curl "http://localhost:3000/api/todos/get?input=%7B%22id%22%3A1%7D"
```

Queries accept GET (input as `?input=<json>`) and POST; mutations accept POST only. Errors come back as
`{ "error": { "code", "message", "issues" } }` with a matching status code (400 for invalid input, 404 for not
found...). A mutation made with curl updates the open browser tabs too.

Responses are plain JSON, so a `Date` becomes an ISO string. JavaScript clients that want real `Date`s can send
`Accept: application/vnd.seroval+json` and decode the answer with [seroval](https://github.com/lxsmnsyc/seroval).

### 5. Add pages with the router

`app/routes.ts` declares the routes as a tree. Child paths are relative to their parent, layouts render their child
where they put `<Outlet />`, and pages loaded with `lazy()` are only downloaded when first visited.

```ts
export const { Router, Link, navigate } = createRouter([
    route({
        path: "/",
        component: App, // nav + <Outlet />
        children: [
            route({ path: "", component: lazy(() => import("./pages/Home.tsx")) }),
            route({
                path: "todos",
                component: lazy(() => import("./pages/TodosLayout.tsx")), // list + <Outlet />
                load: () => createLiveQuery(rpc, "listTodos"),
                children: [
                    route({ path: "", component: lazy(() => import("./pages/TodosIndex.tsx")) }),
                    route({
                        path: ":id",
                        component: lazy(() => import("./pages/TodoPage.tsx")),
                        load: ({ params }) => createLiveQuery(rpc, "getTodo", () => ({ id: Number(params().id) })),
                        error: TodoError,
                    }),
                ],
            }),
            route({ path: "*", component: NotFound }),
        ],
    }),
]);
```

- **Loaders** (`load`) start fetching as soon as you navigate, while the page's code downloads. The page receives the
  result as `props.data`.
- **Layouts stay mounted** while you move between their children: the todo list above does not reload when you switch
  todos.
- **Errors** in a page or its loader show the route's `error` component (or a default one) while the layouts around
  it stay on screen. Its `retry` runs the loader again.
- **Links are typed**: `<Link href="/todos/12">` is fine, `<Link href="/todoz">` fails type checking.

### 6. Style with Panda CSS

Styles are written with `css()` from the generated `styled-system/` folder. Design tokens (colors, spacing...) live
in `panda.config.ts`, and only tokens are accepted: `color: "acent"` is a type error with a "did you mean" hint.

```ts
const button = css({ background: "brand", color: "white", paddingInline: "4", borderRadius: "md" });
```

## Project layout

```
server.ts          Starts the server: procedures, WebSocket, and the app's HTML for every other URL
server/api.ts      Your backend procedures
app/               Your frontend: main.tsx, routes.ts, rpc.ts, App.tsx and pages/
framework/         The framework itself: Solid plugin, RPC, router, production build
tests/             Browser tests (*.test.ts) and type tests (*.types.ts)
panda.config.ts    Design tokens and Panda settings
bunfig.toml        Bun settings: dev server plugin and formatter
```

## Deploying

```bash
bun run build
bun run start   # listens on $PORT, default 3000
```

The build writes everything to `dist/`; only that folder and Bun are needed to run it. `bun run start` runs it from
inside `dist/`, which the build requires. JavaScript and CSS files are cached by browsers for a year (their names
change when their content does); the HTML is re-checked on every visit, so a new deploy shows up right away.

## Limits

- No authentication yet: the request context only carries an id.
- Data in the example app lives in memory and is lost on restart.
- No server-side rendering: the app is a single-page application.
- Over plain JSON HTTP, values like `Date` become strings.
- After hot-reloading a component, that component's own local state resets (state in modules and parent components
  survives).
- Built and tested on Bun 1.4.5 and Solid 2.0.4 only.
