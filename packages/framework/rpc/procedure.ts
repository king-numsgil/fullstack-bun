import type { StandardSchemaV1 } from "./schema.ts";

/** A query reads (and can be kept live); a mutation changes something and invalidates queries. */
export type ProcedureKind = "query" | "mutation";

/**
 * Static tags, or tags computed from the validated input, the result, and the caller's
 * context (to scope a query's tags to its user: `todos:owner:12`).
 */
export type TagsOption<Input, Output = never, Ctx = never> =
    readonly string[] | ((input: Input, output: Output, ctx: Ctx) => readonly string[]);

/**
 * Makes a procedure an MCP tool too (see `createMcpServer`): what a model reads to decide
 * when to call it. The tool runs exactly as the procedure does, middleware and validation
 * included, as the user who signed the client in.
 */
export interface ToolOption<Output> {
    /** The tool's name. Default: the procedure's own (its file's name: "read_file"). */
    name?: string;
    /** A name for people, which clients may show instead. */
    title?: string;
    /** What it does and when to use it, for the model. Describe each input with the schema's `.describe()`. */
    description: string;
    /**
     * Hints for the client (it may ask before a destructive call). `readOnlyHint` comes from
     * the kind: a query is read-only, a mutation is not. `openWorldHint` defaults to false:
     * a procedure works on the app's own data.
     */
    annotations?: { destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
    /**
     * Runs as an MCP task (the 2026 tasks extension) for clients that support them, when the
     * server enables tasks: the call answers at once with a task the client polls, and the
     * procedure goes on in the background, past the client's time limit on a call (about
     * 230 s for Claude). Other clients wait for the answer as usual.
     *
     * A task outlives a restart: the next process runs the procedure again with the same
     * input, and `McpCall.state` holds what the handler saved (`saveState`) to pick the work up
     * where it was. `{ resume: false }` fails such a task instead, for work that must not run twice.
     */
    task?: boolean | { resume: false };
    /**
     * The text the model reads, from the result. Default: a string as it is, anything else as JSON.
     * A method, so a prebuilt option (a helper's return value) is accepted before TypeScript
     * has inferred the handler's result: as a property it would be checked against `unknown`.
     */
    text?(output: Output): string;
    /**
     * What the model gets, as MCP content blocks: text and images (base64 `data` and its
     * `mimeType`), in order. Instead of `text`, for a tool whose answer is more than text (a
     * render's preview); giving both throws when the MCP server starts. A method, like `text`.
     */
    content?(output: Output): ToolContent[];
}

/** One block of a tool's answer, as `ToolOption.content` gives it. */
export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/**
 * A backend function callable from the browser (over the WebSocket) and from
 * anywhere else (over HTTP). Made with `query()` or `mutation()` from
 * `createProcedures()`; you rarely need to name this type yourself.
 */
export interface Procedure<Kind extends ProcedureKind, Ctx, ClientInput, Input, Output> {
    readonly kind: Kind;
    readonly input: StandardSchemaV1<ClientInput, Input> | undefined;
    /** Queries: the tags the result depends on. Mutations: the tags they invalidate. */
    readonly tags: TagsOption<Input, Output, Ctx> | undefined;
    readonly handler: (ctx: Ctx, input: Input) => Output | Promise<Output>;
    /** Set when the procedure is also an MCP tool. */
    readonly tool: ToolOption<Output> | undefined;
    /** Type-only: what a client sends and receives. Never set at runtime. */
    readonly "~types"?: { kind: Kind; input: ClientInput; output: Output };
}

/** Any procedure, as the transports see it. */
export interface AnyProcedure {
    readonly kind: ProcedureKind;
    readonly input: StandardSchemaV1 | undefined;
    readonly tags: readonly string[] | ((input: never, output: never, ctx: never) => readonly string[]) | undefined;
    readonly handler: (ctx: never, input: never) => unknown;
    readonly tool?: ToolOption<never> | undefined;
    /** The middleware it runs behind, outermost first. Set by `guard()`, which the route generator calls. */
    readonly middleware?: readonly AnyMiddleware[];
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

/** Which call a middleware is running for. */
export interface CallInfo {
    /** Dotted, as the client names it: "todos.add". */
    key: string;
    kind: ProcedureKind;
    /**
     * "mcp": called as a tool, through `createMcpServer`. "tool": called as a tool by the
     * app's own code, through `createToolRunner` (a model the server talks to itself).
     */
    transport: "http" | "socket" | "mcp" | "tool";
}

declare const resultBrand: unique symbol;
/** What `next()` resolves with; a middleware returns it (or throws). Opaque on purpose. */
export interface CallResult {
    readonly [resultBrand]: true;
}

export interface MiddlewareArgs<In, Out> {
    /** The context so far: from `createContext`, as narrowed by the middleware outside this one. */
    ctx: In;
    call: CallInfo;
    /** Runs the rest of the chain, then the procedure, with the context it is given. */
    next: (ctx: Out) => Promise<CallResult>;
}

/**
 * Code that runs around every procedure call in a folder of `app/routes/api/`,
 * over HTTP and over the WebSocket alike. See `middleware` from `createProcedures()`.
 */
export interface Middleware<In, Out> {
    readonly "~middleware": (args: MiddlewareArgs<In, Out>) => Promise<CallResult>;
}

/** Any middleware, as the server runs it. */
export interface AnyMiddleware {
    readonly "~middleware": (args: MiddlewareArgs<never, never>) => Promise<CallResult>;
}

/**
 * Combines middlewares into one, run left to right, each receiving the context the
 * previous one passed to `next()`. It only compiles if every middleware accepts what
 * the one before it gives. Use it to export several from a single `_middleware.ts`,
 * keeping each reusable on its own (in a private `_` file, or in server/).
 *
 * @example
 * // app/routes/api/(authed)/_middleware.ts
 * export default chain(requireUser, rateLimit, auditLog);
 */
export function chain<A, B, C>(m1: Middleware<A, B>, m2: Middleware<B, C>): Middleware<A, C>;
export function chain<A, B, C, D>(m1: Middleware<A, B>, m2: Middleware<B, C>, m3: Middleware<C, D>): Middleware<A, D>;
export function chain<A, B, C, D, E>(
    m1: Middleware<A, B>,
    m2: Middleware<B, C>,
    m3: Middleware<C, D>,
    m4: Middleware<D, E>,
): Middleware<A, E>;
export function chain<A, B, C, D, E, F>(
    m1: Middleware<A, B>,
    m2: Middleware<B, C>,
    m3: Middleware<C, D>,
    m4: Middleware<D, E>,
    m5: Middleware<E, F>,
): Middleware<A, F>;
export function chain<A, B, C, D, E, F, G>(
    m1: Middleware<A, B>,
    m2: Middleware<B, C>,
    m3: Middleware<C, D>,
    m4: Middleware<D, E>,
    m5: Middleware<E, F>,
    m6: Middleware<F, G>,
): Middleware<A, G>;
export function chain(...middleware: { readonly "~middleware": unknown }[]): { readonly "~middleware": unknown } {
    type Erased = (args: MiddlewareArgs<unknown, unknown>) => Promise<CallResult>;
    // The overloads checked that each step accepts the previous step's output.
    const steps = middleware.map((entry) => entry["~middleware"] as unknown as Erased);
    const run: Erased = (args) => {
        const step = (index: number, ctx: unknown): Promise<CallResult> => {
            const current = steps[index];
            return current ? current({ ctx, call: args.call, next: (next) => step(index + 1, next) }) : args.next(ctx);
        };
        return step(0, args.ctx);
    };
    return { "~middleware": run };
}

/** The same procedure, as seen from outside a middleware: it now takes `In` as its context. */
export type Guarded<P, In> =
    P extends Procedure<infer Kind, infer _Ctx, infer ClientInput, infer Input, infer Output>
        ? Procedure<Kind, In, ClientInput, Input, Output>
        : never;

/**
 * Puts a procedure behind a middleware: every call runs the middleware first, and the
 * handler receives the context it passes to `next()`. The route generator writes these
 * calls into server/api.gen.ts for each `_middleware.ts` above a procedure, so a
 * procedure cannot opt out of its folder's middleware.
 *
 * It is also the type check that keeps folders and builders in agreement: it fails to
 * compile when the procedure's handler expects more context than the middleware gives
 * (`authed.query` in a folder without the session check, for example).
 */
export function guard<In, Out, P extends AnyProcedure>(
    middleware: Middleware<In, Out>,
    procedure: P & { handler: (ctx: Out, input: never) => unknown },
): Guarded<P, In> {
    const chain = [middleware as unknown as AnyMiddleware, ...(procedure.middleware ?? [])];
    return { ...procedure, middleware: chain } as unknown as Guarded<P, In>;
}

/**
 * All of an app's procedures, as a tree. Its shape is the API: the procedure at
 * `todos.add` is called `rpc.api.todos.add()` in the browser and lives at
 * `/api/todos/add` over HTTP. With file-based routing, the tree is generated from
 * `app/routes/api/` (see server/api.gen.ts).
 */
export interface ProcedureTree {
    readonly [name: string]: AnyProcedure | ProcedureTree;
}

/**
 * A procedure tree whose every procedure accepts `Ctx` as its context, directly or
 * through the middleware guard() put in front of it. createRpcServer requires it of
 * its procedures, with `Ctx` being what its `context` option builds: a procedure that
 * expects more (`ctx.user`) without a middleware above it to provide it fails to compile.
 */
export interface ProcedureTreeFor<Ctx> {
    readonly [name: string]:
        (AnyProcedure & { readonly handler: (ctx: Ctx, input: never) => unknown }) | ProcedureTreeFor<Ctx>;
}

/** Tells a procedure apart from a branch of the tree. */
export function isProcedure(value: AnyProcedure | ProcedureTree): value is AnyProcedure {
    return typeof value.kind === "string" && typeof value.handler === "function";
}

export interface FlatProcedure {
    /** Dotted, as the client names it: "todos.add". */
    key: string;
    /** One entry per level: ["todos", "add"], the HTTP path below the prefix. */
    path: string[];
    procedure: AnyProcedure;
}

const VALID_NAME = /^[A-Za-z0-9_-]+$/;

/** Lists every procedure in a tree with its key and path, rejecting names that cannot be URL segments. */
export function flattenProcedures(tree: ProcedureTree, parent: string[] = []): FlatProcedure[] {
    const out: FlatProcedure[] = [];
    for (const [name, value] of Object.entries(tree)) {
        if (!VALID_NAME.test(name)) {
            throw new Error(
                `rpc: "${[...parent, name].join(".")}" is not a valid procedure name (letters, digits, _ and -)`,
            );
        }
        const path = [...parent, name];
        if (isProcedure(value)) {
            out.push({ key: path.join("."), path, procedure: value });
        } else {
            out.push(...flattenProcedures(value, path));
        }
    }
    return out;
}

type In<S extends StandardSchemaV1> = StandardSchemaV1.InferInput<S>;
type Out<S extends StandardSchemaV1> = StandardSchemaV1.InferOutput<S>;

interface LooseDefinition<Ctx> {
    input?: StandardSchemaV1;
    tags?: AnyProcedure["tags"];
    invalidates?: AnyProcedure["tags"];
    tool?: ToolOption<never>;
    handler: (ctx: Ctx, input: never) => unknown;
}

function build<Ctx>(kind: ProcedureKind, definition: LooseDefinition<Ctx>): AnyProcedure {
    return {
        kind,
        input: definition.input,
        tags: kind === "query" ? definition.tags : definition.invalidates,
        handler: definition.handler,
        tool: definition.tool,
    };
}

/**
 * Gives you `query` and `mutation`, the two ways to define a backend procedure,
 * with handlers typed to receive your app's context (who is calling, a database...),
 * and `middleware` to guard folders of them. Call it once per kind of context (the
 * app does, in server/procedures.ts) and define every procedure with the result.
 *
 * The builders only carry types. What actually runs before a procedure is decided by
 * the `_middleware.ts` files in its folders, and server/api.gen.ts checks the two
 * agree: a procedure built for a context with a `user` must sit below a middleware
 * that provides one.
 *
 * Each procedure can have:
 * - `input`: a schema (zod, or anything implementing Standard Schema). The raw
 *   input is validated before the handler runs, and the handler gets the parsed value.
 * - `tags` (queries): what the result depends on, e.g. `["todos"]`, or a function of the
 *   input, the result and `ctx` (`(input, todos, ctx) => [\`todos:owner:${ctx.user.id}\`]`).
 *   A live query's socket is subscribed to them only after the query succeeded, so
 *   hearing about a tag takes being allowed to read it.
 *
 * Write `handler` before a `tags` or `invalidates` function that takes the result (or
 * `ctx`, which comes after it): TypeScript infers an object literal's types from left
 * to right, and a tags function written first makes the result type `unknown`.
 * - `invalidates` (mutations): what changes, e.g. `["todos"]`. Every live query with a
 *   matching tag refetches, in every open tab, whichever transport ran the mutation.
 * - `tool`: also serve it as an MCP tool (see `ToolOption` and `createMcpServer`). Write it
 *   after `handler` too when its `text` function takes the result.
 *
 * Where a procedure lives (its URL and client name) comes from its place in the
 * procedure tree, not from the procedure itself.
 *
 * @example
 * // app/routes/api/todos/add.ts  →  rpc.api.todos.add(), POST /api/todos/add
 * export default mutation({
 *     input: z.object({ title: z.string() }),
 *     invalidates: ["todos"],
 *     handler: (ctx, input) => store.add(ctx.db, input.title),
 * });
 */
export function createProcedures<Ctx>() {
    /**
     * Defines a read. Its `tags` say what the result depends on, so live queries know
     * when to refetch. Over HTTP it answers GET (input as `?input=<json>`) and POST.
     */
    function query<S extends StandardSchemaV1, O>(definition: {
        input: S;
        // NoInfer: the result type comes from the handler only, not from a tags function's parameter.
        tags?: TagsOption<Out<S>, NoInfer<Awaited<O>>, Ctx>;
        tool?: ToolOption<NoInfer<Awaited<O>>>;
        handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
    }): Procedure<"query", Ctx, In<S>, Out<S>, Awaited<O>>;
    function query<O>(definition: {
        input?: undefined;
        tags?: TagsOption<undefined, NoInfer<Awaited<O>>, Ctx>;
        tool?: ToolOption<NoInfer<Awaited<O>>>;
        handler: (ctx: Ctx) => O | Promise<O>;
    }): Procedure<"query", Ctx, void, undefined, Awaited<O>>;
    function query(definition: LooseDefinition<Ctx>): AnyProcedure {
        return build("query", definition);
    }

    /**
     * Defines a write. After it succeeds, its `invalidates` tags (a list, or a function
     * of the input and result) are announced to every connected client, whose live
     * queries with those tags refetch. Over HTTP it only answers POST.
     */
    function mutation<S extends StandardSchemaV1, O>(definition: {
        input: S;
        invalidates?: TagsOption<Out<S>, NoInfer<Awaited<O>>, Ctx>;
        tool?: ToolOption<NoInfer<Awaited<O>>>;
        handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
    }): Procedure<"mutation", Ctx, In<S>, Out<S>, Awaited<O>>;
    function mutation<O>(definition: {
        input?: undefined;
        invalidates?: TagsOption<undefined, NoInfer<Awaited<O>>, Ctx>;
        tool?: ToolOption<NoInfer<Awaited<O>>>;
        handler: (ctx: Ctx) => O | Promise<O>;
    }): Procedure<"mutation", Ctx, void, undefined, Awaited<O>>;
    function mutation(definition: LooseDefinition<Ctx>): AnyProcedure {
        return build("mutation", definition);
    }

    /**
     * Defines a middleware that receives this builder's context and passes `Out` on.
     * Export it as the default of a `_middleware.ts` in `app/routes/api/`: it then runs
     * around every procedure in that folder and below, over both transports. Throw an
     * `RpcError` to refuse the call; call `next(ctx)` to go on, with a narrower context
     * if you like, and return what it gives back. Code after `await next()` runs once the
     * procedure is done (timing, logging).
     *
     * @example
     * // app/routes/api/(authed)/_middleware.ts
     * export default middleware<AuthedContext>(async ({ ctx, next }) => {
     *     const user = await sessions.userFor(ctx.sessionId);
     *     if (!user) throw new RpcError("UNAUTHORIZED", "Log in first");
     *     return next({ ...ctx, user });
     * });
     */
    function middleware<Out = Ctx>(run: (args: MiddlewareArgs<Ctx, Out>) => Promise<CallResult>): Middleware<Ctx, Out> {
        return { "~middleware": run };
    }

    return { query, mutation, middleware };
}
