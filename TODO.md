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

### Tag subscriptions skip middleware

`_middleware.ts` runs on every procedure call, but subscribing to a tag over the WebSocket is not a call: any socket
that passed the Origin check can subscribe to any tag. It only learns that something changed, not what (it still has
to call the guarded query), but tag names like `todo:12` leak which records change.

### Head tags are browser-only

`@solidjs/meta` tags are set in the browser, so link previews and crawlers only see `app/index.html`'s static head.
Fixing it means rendering head tags on the server, at least for the matched route's title and meta.

## Small things

- **Live queries: test the late answer after unmount.** `createLiveQuery` ignores an answer that lands after its
  owner was disposed (it used to subscribe forever), but only the out-of-order case has a test
  (`tests/router.test.ts`, "a late answer for the previous params...").
- **Live queries: a failed call keeps the previous subscription.** When the latest call throws, the listener from the
  call before it stays (for the old input's tags). Harmless today, since an invalidation refetches the current input,
  but untidy.
- **`framework/router/route.ts` shares its name with pages' `route.ts`.** Possibly confusing when reading; a rename
  (`define.ts`?) was suggested but not decided.
