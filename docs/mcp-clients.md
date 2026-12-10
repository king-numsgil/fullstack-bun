# MCP clients: what they send

Research behind the MCP transport and the OAuth server (2026-12-04), kept for reference: what Claude's clients were
seen doing, and what its connector docs say. The design that came out of it is in `docs/decisions.md` ("MCP: ...",
"The OAuth server's design"); what is still open is in `TODO.md`, "MCP".

## The user's previous MCP server

It works with claude.ai and was read on 2026-12-04. Not linked here on purpose; ask the user for its location when it
is needed again.

How it works: a plain `Bun.serve` plus the official SDK (`@modelcontextprotocol/server` v2, `createMcpHandler`, zod
schemas), stateless, building a fresh `McpServer` per request. Its own OAuth 2.1 authorization server for one user
(about 470 lines): RFC 9728 and RFC 8414 metadata (also under the `/mcp` suffix and `openid-configuration`, since
clients probe several paths), dynamic client registration with the `client_id` an HMAC-signed blob (nothing stored),
redirect URIs from an allowlist (`https://claude.ai/api/mcp/auth_callback`, the same on claude.com, localhost),
PKCE S256 only, signed stateless access and refresh tokens bound to the `/mcp` audience, login attempts limited in
memory. Tools copy the reference filesystem server's names, which models know (`directory_tree`, `list_directory`,
`read_file`, `read_multiple_files`, `search_files`, `write_file`, `edit_file` with exact `oldText`/`newText`
replacements, `move_file`, `delete_file`), with annotations (`readOnlyHint`, `destructiveHint`...), errors returned as
`isError` text written for the model. Long calls (TAMS renders) stay open: the SDK pings every 5 s (`keepAliveMs`),
Bun's `idleTimeout` is 255 s.

## What claude.ai sends

From that server's request log (2026-12-04):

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

## What Claude's connector docs say

claude.com/docs/connectors/building: `authentication`, `lazy-authentication`, `testing`, `troubleshooting`; read
2026-12-04. They list protocol versions only up to 2025-11-25, so they may lag: where they disagree with the log
above, the log wins.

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

## What Claude Code 2.1.336 did

Against a throwaway authorization server (2026-12-04; CIMD and DCR offered, 2-minute access tokens,
`scopes_supported: ["mcp", "offline_access"]`):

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

## Long calls: tasks, progress, MCP Apps

Researched 2026-12-08 for image generation (TAMS) from a cloud session, which cannot reach `modelcontextprotocol.io`:
the extension text below comes from the spec repository through Context7 (SEP-2663 and
`docs/extensions/tasks/overview.mdx`), not the rendered page. Check what you build on against it.

- **Tasks are an extension in 2026-07-28** (`io.modelcontextprotocol/tasks`), no longer core. A server advertises it
  in its `server/discover` capabilities; the client declares it in each request's capabilities, and the server must
  never return a task to a client that did not. Task creation is the server's choice per request, with no opt-in
  argument.
- **Shape**: for a slow `tools/call` the server answers `resultType: "task"` with a flat body: `taskId`, `status`,
  `statusMessage`, `createdAt`, `lastUpdatedAt`, `ttlMs`, `pollIntervalMs`. The task must be durably created before
  the response goes out. Statuses: `working`, `input_required`, `completed`, `cancelled`, `failed`. `tasks/get` is
  the poll; it carries `result` (what the call would have returned) on `completed`, `error` on `failed`,
  `inputRequests` on `input_required`. `tasks/update` takes `inputResponses`; `tasks/cancel` is cooperative (the task
  may still finish). `tasks/list` and the blocking `tasks/result` are gone.
- **Claude's side** (changelog, not connector docs; the English entry says Beta, one article says GA on 2026-11-24,
  unconfirmed): claude.ai and Claude Code on the web start background work from a connector's tool call and fetch the
  result when ready; Claude Code lists them in `/tasks` and a remote task survives exiting the session. Our log shows
  Claude Code declaring the extension on every call. Whether claude.ai's plain chat uses it is not known.
- **The SDK has no runtime** (`@modelcontextprotocol/server` 2.4.0, the latest on npm, checked 2026-12-08): only the
  deprecated 2025-era task types, kept for interop (their `CreateTaskResult` wraps the task in a `task` field, unlike
  2026's flat body), and its source says the 2026 registry has no `Task*` methods. No `io.modelcontextprotocol/tasks`
  string, no task store, no `tasks/get|update|cancel` handlers. `inputRequired` / `inputResponse` (mid-call input) are
  a different mechanism. Building tasks means the job table, advertising the extension, reading per-request client
  capabilities, returning the task body from a tool, and serving the three methods.
- **Spike (2026-12-10): a small addition, no fork.** Through `createMcpHandler`: `extensions` in the `Server`'s
  capabilities reaches `server/discover`; a `tools/call` handler's `resultType: "task"` passes through
  (`stampResultType` lets `tools/call`, `prompts/get` and `resources/read` carry other result types; the SDK adds
  an empty `content: []` to the body); `setRequestHandler("tasks/get", { params }, handler)` registers the methods
  (custom methods take a Standard Schema for their params). The 2026 transport wants an `Mcp-Name` header
  repeating the target: the tool's name, or the task's id for `tasks/*`. Built in the framework (`mcp/tasks.ts`):
  `tool.task: true` and `createMcpServer({ tasks: { db, owner, restore, log } })`; kept in `mcp_tasks` and
  resumed after a restart, owner-only, tested in the testbed's `tests/mcp.test.ts`.
- **Timeouts**: about 230 s from claude.ai (measured below; progress does not reset it); issues report Desktop on
  Windows hard-killing calls at about 4 minutes, not configurable; Claude Code's `MCP_TOOL_TIMEOUT`. How long a TAMS
  render takes with `upscale` and `count: 4` is not measured.
- **MCP Apps (`ui`)** adds to the tool result, it does not replace it: the model still gets its content (an image
  block) and the host also renders the linked UI for the user. It does not help with waiting, since the model's call
  still blocks. From memory of the spec, not checked against the SDK; Claude Code declares `ui` only when the call
  comes through claude.ai or Desktop.
- **The experiment** (built 2026-12-10, results to come): `debug_sleep` (admins only) waits `seconds`, sending
  progress every `every` seconds when `progress` is on, and logs `DEBUG_SLEEP` JSON lines: `start` (with the
  client's `_meta` envelope: protocol, client info, capabilities, so whether it declares
  `io.modelcontextprotocol/tasks`), each `progress`, then `done` or `cancelled` (with the elapsed time: when the
  client gave up, by a cancel or by closing the connection). Checked locally: progress reaches the SDK client, and a
  270 s silent call is not cut by our own server. Runs to make, per client: 200 s and 300 s, with and without
  progress. Read the logs on the droplet:
  `journalctl -u numsgilco --since today --no-pager -o cat | grep DEBUG_SLEEP`.
- **Results so far** (2026-12-10, from claude.ai's chat):
    - The call reaches us from `claude-code` `2.1.342-ccs…` (the Claude Code session behind the chat), which
      declares `extensions: { "io.modelcontextprotocol/tasks": {}, "io.modelcontextprotocol/ui": { mimeTypes:
      ["text/html;profile=mcp-app"] } }`, form and URL elicitation, and roots. So claude.ai's chat does declare tasks.
    - 300 s without progress: the client closed the connection at **240.2 s** (no cancel message); the chat said
      "timed out after 230s". The handler went on until the close aborted it: nothing finishes a job whose request
      is gone unless the server owns it.
    - 300 s with progress: cut at 19 s, by **our own server**: Bun closes a connection quiet for 10 s, a streamed
      answer's pauses between progress reports included. Fixed (`server.timeout(request, 0)` on `/mcp`).
    - 300 s with progress, again: 22 reports sent every 10 s, then the client closed the connection at **230.2 s**,
      matching the chat's "timed out after 230s". Progress does not extend the limit (whether the request carried a
      progress token was not logged then; it is now, `progressReaches`). Without progress the close came at 240 s:
      two clocks, the tool layer's 230 s and something at 240 s when nothing streams. Either way the ceiling is
      about 230 s.
    - **300 s as a task (`debug_sleep_task`): it works.** claude.ai took the task at once: the chat answered
      "It's running" with the task id and its own background job, and the conversation was free meanwhile. It polled
      `tasks/get` every 5 s (our `pollIntervalMs`) for the first minute, then about every 10 s, well past 230 s;
      the task finished at 300.2 s with 29 progress reports in its status message; the next poll saw `completed`
      (two polls, 0.5 s apart), and the result came back to the chat as a later message ("Slept 300 s, with 29
      progress notification(s)"). The SDK's extra `content: []` on the task body bothered nothing.
      `MCP_TASK` lines log each task's events:
      `journalctl -u numsgilco --since today --no-pager -o cat | grep -E "DEBUG_SLEEP|MCP_TASK"`.
- **Answers** (2026-12-10): a call from claude.ai is cut at about 230 s whatever it sends (progress included), and
  a job tied to its request dies with it. claude.ai's chat declares tasks and uses them properly, past the limit,
  without blocking the conversation. Long work (TAMS) should be a task, the server owning the job; clients that do
  not declare tasks get the hybrid below. Desktop and Claude Code in a terminal were not run: claude.ai's chat goes
  through Claude Code, which declares tasks on every call, so they likely behave alike.
- **Plan leaning** (not a decision; the answers above make tasks the main path): the server owns the job (table; it
  finishes and saves the render itself), and `generate` is a task for clients that take one. Then the hybrid: `generate` waits up to about 200 s with progress notifications, and if the job is unfinished returns the job
  ID; `get_job` waits the same budget. The old server's `wait` / `get_job` contract carries over. Tasks go on top
  (the spike says the handler can take them), with the hybrid as the fallback for clients that do not declare the
  extension. The ceiling measured at 230 s means "about 200 s" must stay under it.
