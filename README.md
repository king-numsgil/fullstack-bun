# fullstack-bun

A small fullstack TypeScript framework for personal projects: one codebase for the frontend and the backend, built
on [Bun](https://bun.com) and [Solid 2](https://www.solidjs.com).

> **Status: experiment.** This is a playground for ideas, not a released framework. APIs change freely, and some
> things are missing (see [Limits](#limits)).

## What you get

- **File-based routing** for pages and for the backend: a folder in `app/routes/` is a URL, a file in
  `app/routes/api/` is a backend function. Everything stays fully typed.
- **Solid 2 for the UI**, compiled by Solid's native compiler through a small Bun plugin. No Vite, no Babel.
- **Backend functions you call like local functions**, over a single WebSocket, with full type checking. Each one is
  also a plain HTTP endpoint, for curl, scripts and webhooks.
- **Live data.** Mutations announce what they changed; every open tab showing affected data refreshes it by itself,
  whether the change came from that tab, another tab, or an HTTP request.
- **Fast navigation**: nested layouts that stay on screen, data that starts loading the moment a URL matches, and
  pages whose code downloads in parallel instead of one after the other.
- **PostgreSQL**, queried with plain SQL through Bun's built-in client. Locally, a real Postgres starts with the dev
  server and the tests, from npm: nothing to install. Migrations are plain `.sql` files.
- **Panda CSS** for styling, with design tokens checked at type-check time.
- **Bun for everything else**: dev server with hot reload, production build, tests in a real headless browser, type
  checking and formatting.

## Quick start

```bash
bun install
bun run dev
```

Open http://localhost:3000. Edit a file in `apps/testbed/app/` and the page updates without reloading. Add a folder
to `apps/testbed/app/routes/` and its route exists right away.

The first start creates a local Postgres in `apps/testbed/.data/postgres/` (a few seconds, once). After that, the dev
server starts it, applies new migrations, and only then serves.

The repository is a Bun workspace: the framework is the package `@numsgil/framework` in `packages/framework/`, and
apps live in `apps/`. `bun run dev`, `test` and `typecheck` also work from the root; run the others from the app's
folder (`apps/testbed/`).

| Command             | What it does                                                |
| ------------------- | ----------------------------------------------------------- |
| `bun run dev`       | Development server with hot reload, and its local Postgres  |
| `bun run test`      | All tests, including browser tests and the production build |
| `bun run typecheck` | Type checking (from the root: the framework, then the app)  |
| `bun run codegen`   | Regenerate the route files (dev and the scripts do it too)  |
| `bun fmt`           | Format the code (settings in the root `bunfig.toml`)        |
| `bun run build`     | Production build into `dist/`                               |
| `bun run start`     | Run the production build                                    |
| `bun run migrate`   | Apply new migrations to the database in `DATABASE_URL`      |
| `bun run set-role`  | `<username> <user \| admin>`: change a user's role          |

## How it works, by example

The repository contains a small todo app, `apps/testbed/`, that uses every feature. The snippets below come from it,
and their paths are relative to its folder.

### Routes are folders

```
app/routes/
  layout.tsx              the shell around every page (nav + <Outlet />)
  page.tsx                /
  [...rest]/page.tsx      any other URL: "not found", inside the shell
  login/page.tsx          /login: log in or sign up
  todos/
    page.tsx              /todos: the list, plus an <Outlet /> where a todo opens
    route.ts              its loader: fetches the list
    [id]/
      page.tsx            /todos/12, shown inside the list page
      route.ts            its loader: fetches that todo
      error.tsx           shown if that fails
  api/
    ping.ts               the backend function rpc.api.ping(), also GET /api/ping
    auth/me.ts            rpc.api.auth.me(): the logged-in user, or null
    todos/
      list.ts             rpc.api.todos.list(), also GET /api/todos/list
      _store.ts           a private helper: files starting with _ are not routes
    (authed)/             a group: adds nothing to names, but its middleware requires a login
      todos/add.ts        rpc.api.todos.add(), also POST /api/todos/add
```

| Name         | Meaning                                                                         |
| ------------ | ------------------------------------------------------------------------------- |
| `page.tsx`   | The page at this folder's URL                                                   |
| `layout.tsx` | A shell around the pages below it, shown where it puts `<Outlet />`             |
| `route.ts`   | The page's `export const load` (its data) and optionally `export const preload` |
| `error.tsx`  | What to show when the page fails; everything around it stays                    |
| `[id]`       | A URL parameter                                                                 |
| `[...rest]`  | The rest of the URL                                                             |
| `(name)`     | A group: shares a layout without adding to the URL                              |
| `_anything`  | Private: components, helpers, stores                                            |

Child folders go in one of two places, and the folder decides which:

- **Inside the page** (no `layout.tsx`): `/todos/12` opens _inside_ the `/todos` page, which stays on screen with
  its data. Think of a detail pane next to a list, or a modal over a grid of cards. The page must render
  `<Outlet />`, or the generator stops with an error, and `<Outlet empty={...} />` is what it shows at its own URL.
- **Instead of the page** (with `layout.tsx`): the layout is a shell, and the page and the child folders take turns
  in its outlet. The root folder works this way: the nav stays, and `/` and `/todos` replace each other below it.

`route.ts` and `error.tsx` always belong to `page.tsx`; a layout has no loader of its own. When a shell needs data,
make it a page with an outlet instead.

A generator turns the folder into two files, `app/routes.gen.ts` and `server/api.gen.ts`, which are committed and
never edited by hand. The dev server regenerates them as you add, rename or delete files.

### 1. Write backend functions

Each file in `app/routes/api/` is one backend function: a **query** reads data, a **mutation** changes it. Inputs are
validated with a schema (here [zod](https://zod.dev)) before your code runs.

```ts
// app/routes/api/todos/add.ts
import * as z from "zod";
import { mutation } from "@/server/procedures.ts";
import { store } from "./_store.ts";

export default mutation({
    input: z.object({ title: z.string().trim().min(1) }),
    invalidates: ["todos"], // what this changes
    handler: (ctx, input) => store.add(ctx.db, input.title),
});
```

```ts
// app/routes/api/todos/list.ts
export default query({
    tags: ["todos"], // what this result depends on
    handler: (ctx) => store.list(ctx.db),
});
```

To fail on purpose, throw an `RpcError` with a code such as `NOT_FOUND`; the caller receives that code.

#### Talking to the database

Handlers get the database as `ctx.db`, a [Bun SQL](https://bun.com/docs/runtime/sql) client for PostgreSQL. Queries
are plain SQL in tagged templates; values are sent as parameters, never pasted into the SQL. Name the row type, since
Bun cannot know it:

```ts
// app/routes/api/todos/_store.ts
async add(db: SQL, title: string): Promise<Todo> {
    const [todo] = await db<Todo[]>`
        insert into todos (title) values (${title})
        returning id, title, done, created_at as "createdAt"`;
    ...
}
```

Helpers take the database as their first argument, so a caller can hand them a transaction instead. Transactions are
explicit: open one around the queries that must succeed or fail together, and keep slow work (calling another API)
outside it, since it holds a connection while it is open.

```ts
handler: async (ctx, input) => {
    const receipt = await payments.charge(input); // outside: no transaction waits on this
    return ctx.db.begin(async (tx) => {
        await tx`insert into payments ${tx(receipt)}`;
        return store.markPaid(tx, input.orderId);
    });
},
```

Tables come from migrations: numbered `.sql` files in `db/migrations/` (`0001_create_todos.sql`, `0002_...`). Each
runs once, in order, inside a transaction. To change something, add a migration rather than editing one that has run.

These files run on the server only. If a page imports one by mistake, the build stops with an error saying so
(`import type` is fine: types never reach the browser).

#### Guarding folders with middleware

A `_middleware.ts` runs around every procedure in its folder and below it, over HTTP and over the WebSocket. It can
refuse the call, or hand a narrower context to what is below it. A `(group)` folder adds nothing to procedure names,
so part of a namespace can sit behind middleware:

```
app/routes/api/
  ping.ts                  public: rpc.api.ping()
  todos/list.ts            public: rpc.api.todos.list()
  (authed)/
    _middleware.ts         refuses calls without a logged-in user
    todos/add.ts           rpc.api.todos.add(), only for logged-in users
```

```ts
// app/routes/api/(authed)/_middleware.ts
export default middleware<AuthedContext>(async ({ ctx, next }) => {
    if (!ctx.user) throw new RpcError("UNAUTHORIZED", "Log in first");
    return next({ ...ctx, user: ctx.user });
});

// app/routes/api/(authed)/todos/add.ts
export default authed.mutation({ ..., handler: (ctx, input) => ... ctx.user.id ... });
```

The folder decides what runs: a procedure cannot skip its folder's middleware, whatever it imports. Its builder decides
the types: `authed` (from `createProcedures<AuthedContext>()`) types `ctx.user` as never null, and fails type checking
anywhere no middleware provides it. Middleware runs before input validation, and code after `await next()`
runs once the procedure is done.

For several middlewares in one folder, export them combined: `export default chain(requireUser, rateLimit)` runs them
left to right, and only compiles if each accepts what the one before it gives. Nested `(group)` folders, each with its
own `_middleware.ts`, also stack.

Browser pages on other sites cannot open the WebSocket or POST to procedures (they would carry your users' cookies).
List extra origins with `allowedOrigins` in `createRpcServer` if you need them, and see "Behind a proxy" under
[Deploying](#deploying): an HTTPS proxy can make your own site look like another one, which `PUBLIC_ORIGIN` fixes.

#### Accounts: username and password

Users sign up and log in with a username and a password, on the `/login` page of the example app. Every procedure sees
the logged-in user as `ctx.user` (or `null`), and `rpc.api.auth.me()` returns it to the browser.

```ts
import { auth } from "@/app/auth.ts";

await auth.signup("ada", "a long passphrase");
await auth.login("ada", "a long passphrase");
await auth.logout();
await auth.changePassword("a long passphrase", "an even longer one"); // logs out your other devices
```

How it is kept safe, with nothing but Bun:

- Passwords are hashed with argon2id (`Bun.password`). Usernames are 3 to 32 letters, digits, `_ . -`, unique
  whatever their case; passwords are 8 to 256 characters, with no other rule.
- The session is a random token in an `HttpOnly`, `SameSite=Lax` cookie (also `Secure` in production). The database
  keeps only the token's SHA-256, so leaked rows are not usable sessions. A session lasts 30 days from its last use.
- Every login starts a new session. A wrong password and an unknown username get the same answer, in the same time.
- After 10 failed logins for a username or from an IP, or 10 signups from an IP, within 15 minutes, further attempts
  are refused with `TOO_MANY_REQUESTS`.
- Logging out closes the WebSockets of that session in every tab, so none of them stays logged in.

Logging in goes through plain HTTP routes (`POST /auth/signup`, `/auth/login`, `/auth/logout`, `/auth/password`),
because only an HTTP answer can set a cookie. The browser's WebSocket then reconnects, so its calls run as the new user
and every live query refetches.

There is no email: no verification and no "forgot my password". This is meant for trying things out; an app in
production logs in through Discord instead (next section).

The tables behind accounts (`users`, `passwords`, `sessions`, `discord_accounts`) come with the framework:
`bun run migrate` creates them before your own migrations run, so yours can reference `users` from the start.

#### Logging in through Discord

Create an application in Discord's developer portal, and on its OAuth2 page copy the client id and secret and add
`<your site>/auth/discord/callback` to its Redirects (exactly, port included: `http://localhost:3000/...` in dev).
Then:

```ts
// server.ts: Discord only, no passwords
const auth = createAuthRoutes({ db, onSessionEnded, passwords: false }); // just POST /auth/logout
const discord = createDiscordLogin({
    db,
    onSessionEnded,
    clientId: process.env.DISCORD_CLIENT_ID!,
    clientSecret: process.env.DISCORD_CLIENT_SECRET!,
    admins: ["<your Discord user id>"], // made admin when they log in
});
// Bun.serve({ routes: { ...auth, ...discord, ... } })

// the login page
import { loginWithDiscord } from "@numsgil/framework/auth/client";
<button onClick={() => loginWithDiscord()}>Log in with Discord</button>;
```

- The button leaves for Discord and comes back logged in, at `next` (default "/"). A failed login comes back to
  `/login?error=denied|expired|failed`.
- The first login of a Discord account creates its user, named after the Discord username ("-2"... when taken).
  Later ones find it by Discord's id, so renaming on Discord changes nothing here. Anyone can sign up.
- Only the `identify` scope is asked for: id and username, no email.
- Behind a proxy, set `PUBLIC_ORIGIN` (see [Deploying](#deploying)) so the redirect URI is your public address.
- Tests log in through a fake Discord: `startFakeDiscord()` from `@numsgil/framework/testing`, whose `login` you pass
  to `createDiscordLogin` and whose `logIn(base)` resolves with a session cookie (see numsgil.co's tests).

#### Letting Claude in: OAuth

An AI client like Claude (claude.ai, Claude Code) signs in to your app the way you would sign in to a site "with
Google": it sends you to a page of your app that asks "Allow claude.ai to act as you?", and if you say yes, it gets
tokens that work as you, on one endpoint (`/mcp` by default), until you revoke them.

```ts
// server.ts
const oauth = createOAuthServer({ db });
Bun.serve({
    routes: {
        ...oauth.routes, // discovery documents, /oauth/authorize, /oauth/token, /oauth/revoke...
        ...mcp.routes, // /mcp, behind oauth.authenticate (see "Tools for Claude: MCP" below)
    },
});
```

The question page is yours (`app/routes/oauth/consent/page.tsx` in the example app), so it looks like the rest of the
app: it reads what is asked with `createOAuthConsent()` from `@numsgil/framework/auth/client`, has the person log in
first if needed, and answers. How it is kept safe:

- Clients are named by the address of a document they publish (Claude Code's is
  `https://claude.ai/oauth/claude-code-client-metadata`), and the page shows that address's host, never the name the
  client gives itself. `trustedClients` limits sign-ins to the ones you list.
- Fetching that document never reaches your own network (private addresses are refused) or follows redirects.
- Every sign-in proves it is the one that started (PKCE), and tokens only work at the address they were asked for.
- The database keeps only hashes of tokens. Access tokens last an hour; refresh tokens work once, and one used twice
  (someone copied it) ends the whole grant.
- Changing your password ends every grant. `listGrants` and `revokeGrant` let an app show and end them one by one.

#### Tools for Claude: MCP

Once signed in, Claude calls your app's tools at `/mcp`. A tool is a procedure you chose to show it: add a `tool`
option, and it runs exactly as the procedure does, as the person who said yes, with the same folders' middleware,
input validation and row rules as their own pages.

```ts
// app/routes/api/(authed)/todos/add.ts
export default authed.mutation({
    input: z.object({ title: z.string().trim().min(1).describe("What there is to do") }),
    handler: (ctx, input) => store.add(ctx.db, ctx.user, input.title),
    invalidates: (_input, todo) => todoChangeTags(todo),
    tool: {
        name: "add_todo", // default: the file's name, "add"
        description: "Adds a todo to the user's list.", // what the model reads to decide
        text: (todo) => `Added todo ${todo.id}: ${todo.title}`, // default: the result as JSON
    },
});

// server.ts
const mcp = createMcpServer({
    name: "todos",
    version: "1.0.0",
    instructions: "The user's todo list.", // read by the model before any tool
    procedures,
    authenticate: oauth.authenticate,
    context: (session) => ({ id: crypto.randomUUID(), db, user: session.user, sessionId: session.id }),
    invalidate: rpc.invalidate, // so pages open in the browser see what Claude changed
});
```

- The input schema becomes the tool's JSON Schema, with each field's `.describe()`: describe them for the model.
  It must be an object (tool arguments always are), and its library must give JSON Schema (zod 4 does).
- A query is marked read-only for the client, a mutation not; `annotations` adds `destructiveHint` (the client may
  ask before such a call) and `idempotentHint`.
- What goes wrong reaches the model as a tool error with the message, which it can read and act on: "Admins only",
  a NOT_FOUND, each invalid field. Unexpected errors say "Internal error" in production, and are logged.
- Two tools with one name, or an input that cannot be a tool's, fail when the server starts.
- It serves both MCP protocol versions Claude's clients use (2026-07-28, and the older one with `initialize`),
  through the official SDK. Nothing is kept between requests.
- Tests skip the sign-in with `grantAccessToken(db, userId, resourceUrl)` from `@numsgil/framework/testing`, and call
  the tools with the SDK's client (`@modelcontextprotocol/client`).

#### Who may do what

- **Procedures**, by folder: `(authed)/` needs a logged-in user, `(authed)/(admin)/` an admin. Their builders
  (`authed`, `admin`) type `ctx.user` accordingly.
- **Rows**, in the SQL: the rules live as small functions in `server/policies.ts`, and stores use them inside their
  queries. In the example app, users see and change their own todos, admins every todo, visitors none. A todo you
  may not see answers `NOT_FOUND`, exactly like one that does not exist.
- **Live updates**: a page only hears about changes to data it was allowed to read (see below).

```ts
// app/routes/api/todos/_store.ts: checking and changing are one statement
await db`update todos set done = not done where id = ${id} and ${todosVisibleTo(db, viewer)}`;
// todosVisibleTo: owner_id = <the viewer> for a user, true for an admin, false for a visitor
```

Roles are `user` and `admin`. Make the first admin from the command line:

```bash
bun run set-role ada admin
```

The browser knows the role (`rpc.api.auth.me()` returns it), so the example app shows "Manage users" to admins only.
That is comfort, not security: the server refuses everyone else anyway.

### 2. Call them from the browser

The folder structure is the API: `api/todos/add.ts` is `rpc.api.todos.add()`.

```ts
const todo = await rpc.api.todos.add({ title: "milk" });
```

Calls are checked: a missing `title` or a misspelled name is a type error.

### 3. Load data for a page, and keep it live

A route's `route.ts` says what data it needs. `createLiveQuery` calls a query and keeps the result current: when
`todos.add` runs anywhere, every list showing `todos.list` refreshes, because their tags match.

A page hears about a tag only once a query that returned it succeeded for its user: the server subscribes it then,
and nothing else can. Tags can depend on who asks (`tags: (input, result, ctx) => [...]`), so the example's lists
are tagged per owner and nobody learns when someone else's todos change.

```ts
// app/routes/todos/[id]/route.ts
export const load = ({ params }: LoadArgs<"/todos/:id">) =>
    createLiveQuery(rpc, "todos.get", () => ({ id: Number(params().id) }));
```

```tsx
// app/routes/todos/[id]/page.tsx
export default function TodoPage(props: RouteProps<"/todos/:id", ReturnType<typeof load>>) {
    return <h2>{props.data().title}</h2>;
}
```

`RouteProps` and `LoadArgs` take the page's whole URL, so a page at `todos/[id]/comments/` sees `params.id` too.
The generated route tree checks it against the folder: `RouteProps<"/todos/:todoId">` there is a type error.

The loader starts as soon as the URL matches, while the page's code is still downloading. Values like `Date` arrive
as real `Date`s in the browser, not strings.

### 4. Use the same functions over HTTP

Every backend function is also an HTTP endpoint at `/api/` plus its path:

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

### 5. Navigate

```tsx
import { Link } from "@/app/router.ts";

<Link href={`/todos/${todo.id}`}>{todo.title}</Link>;
```

- **Links are typed**: `<Link href="/todos/12">` is fine, `<Link href="/todoz">` fails type checking.
- **Parents stay mounted** while you move between their children: the todo list does not reload when you switch
  todos.
- **Code downloads in parallel**: opening `/todos/12` fetches the todos page and the todo page at the same time,
  and the data alongside them. Routes with children are downloaded in the background once the first page has
  loaded; the others when a link to them is hovered. `route.ts` can change that with `export const preload = "eager" | "intent" | "none"`.
- **A page stays mounted while only its params change**: going from `/todos/12` to `/todos/13` updates
  `props.params`, it does not rebuild the page. Key what depends on the param (`<Show when={...} keyed>`) when it
  must start over.
- **A page can refuse to be left**, for unsaved changes: `beforeLeave(() => !dirty() || confirm("Leave?"))` (one more of
  `createRouter`'s results to export from `app/router.ts`) is asked before every navigation while the page is mounted, Back and Forward included. Closing
  the tab is the browser's: add a `beforeunload` listener for that.

### 6. Set the page title (and other head tags)

Render `<Title>`, `<Meta>` or `<Link>` from [`@solidjs/meta`](https://github.com/solidjs/solid-meta) anywhere in
a page. The deepest route on screen wins, and leaving it brings back the one above:

```tsx
// app/routes/layout.tsx: the default
<Title>fullstack-bun</Title>
// app/routes/todos/[id]/page.tsx: while this todo is open
<Title>{props.data().title} · Todos</Title>
```

This is an SPA, so crawlers and link previews (Discord, Slack...) only see the static head of `app/index.html`.

### 7. Style with Panda CSS and the Numsgil design system

The framework comes with its own look, **Numsgil**: square cut corners, tracked uppercase labels, a soft serif for
reading, goblin green on a dark forest ground, dark by default with a light theme. Open `/styleguide` to see every
piece. It is its own package, `@numsgil/design`, which an app's `panda.config.ts` names:

```ts
export default defineConfig({ designSystem: "@numsgil/design", include: ["./app/**/*.{ts,tsx}"] /* ... */ });
```

Plain elements already wear it: a `<button>`, `<input>`, `<a>` or `<h2>` with no class looks right. For more, use
the recipes from `@/styled-system/recipes`:

```tsx
import { button, field, panel } from "@/styled-system/recipes";

<section class={panel()}>
    <button class={button({ tone: "primary" })}>Save</button>
    <button class={button({ tone: "danger", size: "sm" })}>Delete</button>
</section>;
```

| Recipe         | For                                                                         |
| -------------- | --------------------------------------------------------------------------- |
| `button`       | `tone`: primary, secondary, ghost, danger; `size`: sm, md                   |
| `field`        | A labelled input: `root`, `label`, `hint`, `error` (use `aria-invalid`)     |
| `panel`        | A framed block; `marker`: corner, top, none                                 |
| `tag`          | Small outlined label; `tone`: accent, gold, rose, sky, muted                |
| `alert`        | Message box: `root`, `title`; `tone`: danger, warning, ok                   |
| `toggleSwitch` | `<button role="switch" aria-checked>`                                       |
| `dataTable`    | A table; `data-num` cells, `aria-current="true"` row (animated), `data-hit` |
| `meter`        | A gauge: `track`, `fill` (width inline); `level`: ok, mid, low              |
| `navLink`      | A link in a navigation bar, underlined while `aria-current="page"`          |
| `dialog`       | A modal `<dialog>`: `root`, `content`, `title`, `actions` (see below)       |

`dialog` needs no script to open or close. A `<button commandfor="id" command="show-modal">` opens it. Escape closes
it, and so does a click on the backdrop when the dialog has `closedby="any"`. Buttons inside a `<form method="dialog">`
close it and put their `value` in `dialog.returnValue`, which `onClose` can read. It is drawn in the browser's top
layer, so a parent's `overflow` or `z-index` never hides it and no portal is needed. `/styleguide` has an example.

For anything else, write styles with `css()`. Only the system's tokens are accepted (colors like `fg`, `muted`,
`accent`, `surface`; text styles like `label`, `title`, `mono`): `color: "acent"` is a type error with a "did you
mean" hint, and colors switch with the theme by themselves.

```ts
import { css } from "@/styled-system/css";

const note = css({ textStyle: "prose", color: "fg", maxWidth: "prose", paddingBlock: "4" });
```

The package also has components every app can use, `Logo` (the goblin) and `ThemeToggle`, and the fonts:

```tsx
import { applyStoredTheme, Logo, ThemeToggle } from "@numsgil/design";
import "@numsgil/design/fonts";
```

The goblin is the favicon too. An app's `index.html` links it straight from the package, and the build copies it:

```html
<link rel="icon" type="image/svg+xml" href="@numsgil/design/assets/goblin.svg" />
<link rel="icon" type="image/png" sizes="32x32" href="@numsgil/design/assets/goblin-32.png" />
<link rel="apple-touch-icon" href="@numsgil/design/assets/goblin-180.png" />
```

The theme follows the OS until someone picks one; `ThemeToggle` switches it, and `setTheme` / `currentTheme` are
there to build another control. Call `applyStoredTheme()` once before the first render.

An app's own imports start with `@/` from its folder (`@/server/procedures.ts`), set up in its `tsconfig.json`; the
framework's name one of its entries: `@numsgil/framework/router`, `/rpc/client`, `/rpc/solid`, `/auth/client`, `/errors`
in the browser, `/server` and `/db` on the server. Importing a server entry from a page fails, in dev and in the build.

## Project layout

```
packages/framework/    The framework (@numsgil/framework): plugins, route generator, RPC, router, database,
                       build, and the commands apps run (numsgil-dev, numsgil-build...)
packages/design/       The Numsgil design system (@numsgil/design): tokens, recipes, fonts, shared components
apps/testbed/          The example todo app, and the framework's tests
tsconfig.base.json     Compiler options every package extends
bunfig.toml            Formatter settings, for every package
```

Inside an app:

```
app/routes/        Your pages and backend functions (see above)
app/router.ts      The router, built from the generated route tree
app/rpc.ts         The browser's connection to the backend
db/migrations/     The database's tables, as numbered .sql files
server/            Server-only code: procedures.ts (context and builders), api.gen.ts (generated)
server.ts          Starts the server: backend functions, WebSocket, and the app for every other URL
tests/             Browser tests (*.test.ts), type tests (*.types.ts), setup.ts (starts the test database)
panda.config.ts    Panda settings (designSystem: "@numsgil/design")
bunfig.toml        Bun settings: dev server plugins and test setup
.data/             The local Postgres's files (git-ignored)
```

## Deploying

```bash
bun run build
DATABASE_URL=postgres://user:password@host:5432/app bun run migrate
DATABASE_URL=postgres://user:password@host:5432/app bun run start   # listens on $PORT, default 3000
```

The production server connects to the database in `DATABASE_URL` (Bun also reads it from a `.env` file) and never
changes its tables: run `bun run migrate` when deploying, before starting the new version.

The build writes everything to `dist/`; only that folder and Bun are needed to run it. `bun run start` runs it from
inside `dist/`, which the build requires. The home page's code is preloaded by the HTML so it arrives with the app.
JavaScript and CSS files are cached by browsers for a year (their names change when their content does); the HTML is
re-checked on every visit, so a new deploy shows up right away.

### Behind a proxy: set PUBLIC_ORIGIN

The server refuses WebSocket connections and POSTs from browser pages on other sites (procedures, logout, uploads, the
OAuth consent). It compares the page's address (the browser's `Origin` header) with its own, which it works out from
the request it receives. Behind a proxy that handles HTTPS (Cloudflare, nginx, a hosting platform), Bun usually
receives plain `http://` while the browser says `https://yoursite`. They don't match, so **live data, every mutation
and logging out fail with 403 in production** while everything works locally. The Discord redirect and the OAuth URLs
would point to `http://` too.

The fix is one variable in the server's environment, with no code change:

```sh
PUBLIC_ORIGIN=https://yoursite.com
```

Every origin check allows it, and `createDiscordLogin` and `createOAuthServer` use it as their `origin`. It is read
when each of them is created, and must be an origin alone (no path or trailing slash: the server refuses to start
otherwise). How a host forwards requests varies, so try one mutation and a logout on the deployed site before relying
on it.

## Limits

- Login is username and password, or Discord: no email, no password reset, and one Discord account per user (no
  linking it to an existing password account).
- Login attempt limits are counted in memory, per server process, and forgotten on restart. Behind a proxy, every
  request seems to come from the proxy's IP, so the per-IP limit applies to everyone at once.
- Query results are not checked against your tables: the row type you name is trusted.
- No server-side rendering: the app is a single-page application.
- Over plain JSON HTTP, values like `Date` become strings.
- After hot-reloading a component, that component's own local state resets (state in modules and parent components
  survives).
- In dev, edits inside a route folder created after the dev server started are only picked up after a restart (a Bun
  limitation; the dev server prints a reminder).
- Built and tested on Bun 1.4.5 and Solid 2.0.4 only.
