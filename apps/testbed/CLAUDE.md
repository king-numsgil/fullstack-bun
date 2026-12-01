# The testbed

Today's todo app. It exists to exercise the framework: most of `tests/` are framework tests that use it as their
subject, so a framework change is checked here (`bun run test` from the root or from this folder).

## Testing

- Browser tests use `Bun.WebView` against `startServer(0)`. Wait for conditions with a polling `waitFor`, never fixed
  sleeps (a short sleep before a mutation, to let subscriptions land, is the one exception).
- `tests/production.test.ts` builds into a temp folder and runs the built server, like `bun run start`.
- `tests/generate.test.ts` runs the generator on throwaway route folders in the OS temp directory.
- `view.goBack()` / `goForward()` wait for a page load that client-side navigation never fires: use
  `view.evaluate("(history.back(), true)")`.
- `view.click(selector)` waits for the element to be in the viewport and never scrolls: `view.scrollTo(selector)`
  first when it may be below the fold (the default view is 800×600, where two-column pages stack).
- Controls transition their colors, so read a computed color with `waitFor`, not right after changing the theme.
- Type tests (`tests/*.types.ts`) use `// @ts-expect-error` lines that `bun check` enforces. Never write the literal
  directive text inside a comment: TypeScript treats it as a directive.
- Each test file that starts a server gets its own database: `createTestDatabase()` in `beforeAll`,
  `startServer({ port: 0, db: database.db })`, and `database.drop()` in `afterAll`. The preload (`tests/setup.ts`)
  starts Postgres and migrates the `test_template` before any file runs, and stops it after the run.
- A server in another process (`tests/production.test.ts`) gets `DATABASE_URL: database.url`.
- Logged-in tests use `tests/auth-helpers.ts`: `signUp(base)` returns a `Cookie` header for `fetch`; `logInView`
  puts that session in a WebView, and `joinSessionInView` puts the same session in a second one. A file that signs up
  more than 10 users needs `startServer({ ..., limiter: createAttemptLimiter({ max: 1000 }) })`.
- A test that imports a package directly (`tests/rpc.test.ts` decodes with `seroval`) needs it in this
  package.json: installs are isolated.

## Gotchas

- `Bun.WebView`s of one test process share cookies (Chrome backend on Windows). A script cannot overwrite an
  HttpOnly cookie, so `document.cookie = "session=..."` is silently ignored after a server-set login; log out through
  `fetch` first (`logInView` does).
- `view.evaluate()` awaits a returned promise: `evaluate("fetch(...).then((r) => r.status)")` works.
- Under the DOM lib, `new WebSocket(url, { headers })` does not type-check (protocols only); tests cast to Bun's
  constructor signature (`tests/authorization.test.ts`).
