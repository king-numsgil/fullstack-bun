// createToolRunner: the MCP tools, called by the app's own code with a context it gives.
import { expect, test } from "bun:test";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { createProcedures, createToolRunner, guard, type CallInfo } from "@numsgil/framework/server";

interface Context {
    user: string | null;
}

const { query, mutation, middleware } = createProcedures<Context>();
const seen: CallInfo[] = [];
const requireUser = middleware(async ({ ctx, call, next }) => {
    seen.push(call);
    if (!ctx.user) {
        throw new RpcError("UNAUTHORIZED", "Log in first");
    }
    return next(ctx);
});

const procedures = {
    notes: {
        read: guard(
            requireUser,
            query({
                input: z.object({ path: z.string().describe("Where") }),
                handler: (ctx, input) => ({ text: `${ctx.user} read ${input.path}` }),
                tool: { description: "Reads a note", text: (result: { text: string }) => result.text },
            }),
        ),
        write: mutation({
            input: z.object({ path: z.string() }),
            handler: (_ctx, input) => input.path,
            invalidates: (input) => [`note:${input.path}`],
            tool: { description: "Writes a note" },
        }),
        hidden: query({ handler: () => "not a tool" }),
    },
};

test("lists the tools with their JSON Schemas and annotations", () => {
    const runner = createToolRunner({ procedures });
    expect(runner.tools.map((tool) => tool.name)).toEqual(["read", "write"]);
    const read = runner.tools[0];
    expect(read?.description).toBe("Reads a note");
    expect(read?.inputSchema).toMatchObject({
        type: "object",
        properties: { path: { type: "string", description: "Where" } },
    });
    expect(read?.annotations?.readOnlyHint).toBe(true);
    expect(runner.tools[1]?.annotations?.readOnlyHint).toBe(false);
});

test("calls run as the given context, through middleware, as transport 'tool'", async () => {
    const runner = createToolRunner({ procedures });
    seen.length = 0;
    expect(await runner.call("read", { user: "ada" }, { path: "/a.md" })).toEqual({
        content: [{ type: "text", text: "ada read /a.md" }],
        isError: false,
        data: { text: "ada read /a.md" },
    });
    expect(seen).toEqual([{ key: "notes.read", kind: "query", transport: "tool" }]);

    const refused = await runner.call("read", { user: null }, { path: "/a.md" });
    expect(refused).toEqual({ content: [{ type: "text", text: "Log in first" }], isError: true, data: undefined });
});

test("invalid input, unknown tools and mutations' tags", async () => {
    const invalidated: string[] = [];
    const runner = createToolRunner({ procedures, invalidate: (tags) => invalidated.push(...tags) });
    const invalid = await runner.call("read", { user: "ada" }, { path: 3 });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]).toMatchObject({ type: "text", text: expect.stringContaining("- path:") });

    expect(await runner.call("hidden", { user: "ada" }, {})).toEqual({
        content: [{ type: "text", text: 'No tool named "hidden"' }],
        isError: true,
        data: undefined,
    });

    const written = await runner.call("write", { user: "ada" }, { path: "/b.md" });
    expect(written).toEqual({ content: [{ type: "text", text: "/b.md" }], isError: false, data: "/b.md" });
    expect(invalidated).toEqual(["note:/b.md"]);
});
