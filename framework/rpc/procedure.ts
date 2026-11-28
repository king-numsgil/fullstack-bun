import type { StandardSchemaV1 } from "./schema.ts";

/** A query reads (and can be kept live); a mutation changes something and invalidates queries. */
export type ProcedureKind = "query" | "mutation";

/** Static tags, or tags computed from the validated input (and, for mutations, the result). */
export type TagsOption<Input, Output = never> =
    readonly string[] | ((input: Input, output: Output) => readonly string[]);

/**
 * A backend function callable from the browser (over the WebSocket) and from
 * anywhere else (over HTTP). Made with `query()` or `mutation()` from
 * `createProcedures()`; you rarely need to name this type yourself.
 */
export interface Procedure<Kind extends ProcedureKind, Ctx, ClientInput, Input, Output> {
    readonly kind: Kind;
    readonly input: StandardSchemaV1<ClientInput, Input> | undefined;
    /** Queries: the tags the result depends on. Mutations: the tags they invalidate. */
    readonly tags: TagsOption<Input, Output> | undefined;
    readonly handler: (ctx: Ctx, input: Input) => Output | Promise<Output>;
    /** Type-only: what a client sends and receives. Never set at runtime. */
    readonly "~types"?: { kind: Kind; input: ClientInput; output: Output };
}

/** Any procedure, as the transports see it. */
export interface AnyProcedure {
    readonly kind: ProcedureKind;
    readonly input: StandardSchemaV1 | undefined;
    readonly tags: readonly string[] | ((input: never, output: never) => readonly string[]) | undefined;
    readonly handler: (ctx: never, input: never) => unknown;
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
    handler: (ctx: Ctx, input: never) => unknown;
}

function build<Ctx>(kind: ProcedureKind, definition: LooseDefinition<Ctx>): AnyProcedure {
    return {
        kind,
        input: definition.input,
        tags: kind === "query" ? definition.tags : definition.invalidates,
        handler: definition.handler,
    };
}

/**
 * Gives you `query` and `mutation`, the two ways to define a backend procedure,
 * with handlers typed to receive your app's context (who is calling, a database...).
 * Call it once (the app does, in server/procedures.ts) and define every procedure
 * with the result.
 *
 * Each procedure can have:
 * - `input`: a schema (valibot, zod, anything implementing Standard Schema). The raw
 *   input is validated before the handler runs, and the handler gets the parsed value.
 * - `tags` (queries): what the result depends on, e.g. `["todos"]`.
 * - `invalidates` (mutations): what changes, e.g. `["todos"]`. Every live query with a
 *   matching tag refetches, in every open tab, whichever transport ran the mutation.
 *
 * Where a procedure lives (its URL and client name) comes from its place in the
 * procedure tree, not from the procedure itself.
 *
 * @example
 * // app/routes/api/todos/add.ts  →  rpc.api.todos.add(), POST /api/todos/add
 * export default mutation({
 *     input: v.object({ title: v.string() }),
 *     invalidates: ["todos"],
 *     handler: (ctx, input) => store.add(input.title),
 * });
 */
export function createProcedures<Ctx>() {
    /**
     * Defines a read. Its `tags` say what the result depends on, so live queries know
     * when to refetch. Over HTTP it answers GET (input as `?input=<json>`) and POST.
     */
    function query<S extends StandardSchemaV1, O>(definition: {
        input: S;
        tags?: TagsOption<Out<S>>;
        handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
    }): Procedure<"query", Ctx, In<S>, Out<S>, Awaited<O>>;
    function query<O>(definition: {
        input?: undefined;
        tags?: readonly string[];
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
        invalidates?: TagsOption<Out<S>, Awaited<O>>;
        handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
    }): Procedure<"mutation", Ctx, In<S>, Out<S>, Awaited<O>>;
    function mutation<O>(definition: {
        input?: undefined;
        invalidates?: TagsOption<undefined, Awaited<O>>;
        handler: (ctx: Ctx) => O | Promise<O>;
    }): Procedure<"mutation", Ctx, void, undefined, Awaited<O>>;
    function mutation(definition: LooseDefinition<Ctx>): AnyProcedure {
        return build("mutation", definition);
    }

    return { query, mutation };
}
