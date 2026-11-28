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
    /** URL segment after the prefix: `/api/<namespace>/<name>`. */
    readonly namespace: string | undefined;
    /** Defaults to the procedure's key in the router. */
    readonly name: string | undefined;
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
    readonly namespace: string | undefined;
    readonly name: string | undefined;
    readonly input: StandardSchemaV1 | undefined;
    readonly tags: readonly string[] | ((input: never, output: never) => readonly string[]) | undefined;
    readonly handler: (ctx: never, input: never) => unknown;
}

/**
 * All of an app's procedures, by name. The name is what the browser client calls
 * (`rpc.api.addTodo`), and the default last part of the HTTP URL.
 */
export type Router = Record<string, AnyProcedure>;

interface Placement {
    namespace?: string;
    name?: string;
}

type In<S extends StandardSchemaV1> = StandardSchemaV1.InferInput<S>;
type Out<S extends StandardSchemaV1> = StandardSchemaV1.InferOutput<S>;

interface LooseDefinition<Ctx> extends Placement {
    input?: StandardSchemaV1;
    tags?: AnyProcedure["tags"];
    invalidates?: AnyProcedure["tags"];
    handler: (ctx: Ctx, input: never) => unknown;
}

function build<Ctx>(kind: ProcedureKind, definition: LooseDefinition<Ctx>): AnyProcedure {
    return {
        kind,
        namespace: definition.namespace,
        name: definition.name,
        input: definition.input,
        tags: kind === "query" ? definition.tags : definition.invalidates,
        handler: definition.handler,
    };
}

/**
 * Gives you `query` and `mutation`, the two ways to define a backend procedure,
 * with handlers typed to receive your app's context (who is calling, a database...).
 * Call it once and define every procedure with the result.
 *
 * Each procedure can have:
 * - `input`: a schema (valibot, zod, anything implementing Standard Schema). The raw
 *   input is validated before the handler runs, and the handler gets the parsed value.
 * - `namespace` / `name`: where it lives over HTTP, `/api/<namespace>/<name>`. Without
 *   a namespace it is `/api/<name>`; the name defaults to the procedure's key.
 * - `tags` (queries): what the result depends on, e.g. `["todos"]`.
 * - `invalidates` (mutations): what changes, e.g. `["todos"]`. Every live query with a
 *   matching tag refetches, in every open tab, whichever transport ran the mutation.
 *
 * @example
 * const { query, mutation } = createProcedures<AppContext>();
 *
 * export const procedures = {
 *     listTodos: query({ namespace: "todos", name: "list", tags: ["todos"], handler: () => todos }),
 *     addTodo: mutation({
 *         namespace: "todos",
 *         name: "add",
 *         input: v.object({ title: v.string() }),
 *         invalidates: ["todos"],
 *         handler: (ctx, input) => addTodo(input.title),
 *     }),
 * };
 */
export function createProcedures<Ctx>() {
    /**
     * Defines a read. Its `tags` say what the result depends on, so live queries know
     * when to refetch. Over HTTP it answers GET (input as `?input=<json>`) and POST.
     */
    function query<S extends StandardSchemaV1, O>(
        definition: Placement & {
            input: S;
            tags?: TagsOption<Out<S>>;
            handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
        },
    ): Procedure<"query", Ctx, In<S>, Out<S>, Awaited<O>>;
    function query<O>(
        definition: Placement & {
            input?: undefined;
            tags?: readonly string[];
            handler: (ctx: Ctx) => O | Promise<O>;
        },
    ): Procedure<"query", Ctx, void, undefined, Awaited<O>>;
    function query(definition: LooseDefinition<Ctx>): AnyProcedure {
        return build("query", definition);
    }

    /**
     * Defines a write. After it succeeds, its `invalidates` tags (a list, or a function
     * of the input and result) are announced to every connected client, whose live
     * queries with those tags refetch. Over HTTP it only answers POST.
     */
    function mutation<S extends StandardSchemaV1, O>(
        definition: Placement & {
            input: S;
            invalidates?: TagsOption<Out<S>, Awaited<O>>;
            handler: (ctx: Ctx, input: Out<S>) => O | Promise<O>;
        },
    ): Procedure<"mutation", Ctx, In<S>, Out<S>, Awaited<O>>;
    function mutation<O>(
        definition: Placement & {
            input?: undefined;
            invalidates?: TagsOption<undefined, Awaited<O>>;
            handler: (ctx: Ctx) => O | Promise<O>;
        },
    ): Procedure<"mutation", Ctx, void, undefined, Awaited<O>>;
    function mutation(definition: LooseDefinition<Ctx>): AnyProcedure {
        return build("mutation", definition);
    }

    return { query, mutation };
}
