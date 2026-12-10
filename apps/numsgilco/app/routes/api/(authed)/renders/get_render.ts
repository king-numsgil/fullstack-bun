import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { ToolContent } from "@numsgil/framework/server";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { DETAIL_SIDE, preview, tiles, type Tile } from "@/server/renders/images.ts";
import { renderKeys, renderStore, type Generation, type Render } from "@/server/renders/store.ts";
import { ulidSchema } from "@/server/ulid.ts";

const GRIDS = { "2x2": 2, "3x3": 3 } as const;

/** A render's details, as the model reads them. */
function details(call: Generation, render: Render): string {
    const when = call.createdAt.toISOString().replace("T", " ").slice(0, 16);
    const { seed: _seed, count: _count, ...settings } = call.params;
    return [
        `Render ${render.id} (call ${call.id}, ${when} UTC${call.clientHost ? `, from ${call.clientHost}` : ""})`,
        `${render.width}x${render.height}, seed ${render.seed ?? "unknown"}, ${render.url}`,
        `in a note: ![[render:${render.id}]]`,
        `model: ${call.model}`,
        `prompt: ${call.prompt}`,
        ...(call.negativePrompt ? [`negative prompt: ${call.negativePrompt}`] : []),
        `settings: ${JSON.stringify(settings)}`,
    ].join("\n");
}

/** Where a tile is, in words. */
function tileName(tile: Tile, size: number): string {
    return `Tile row ${tile.row + 1} of ${size}, column ${tile.column + 1} of ${size}:`;
}

/**
 * `rpc.api.renders.get_render({ id, tiles? })`, the MCP tool: one of the caller's renders
 * with what made it, and the picture: whole, at about what the model can see, or cut into
 * tiles to see its details.
 */
export default authed.query({
    input: z.object({
        id: ulidSchema.describe("The render's id (from generate, get_job or list_renders)"),
        tiles: z
            .enum(["2x2", "3x3"])
            .optional()
            .describe("Cut the render into this grid and send each piece, to see details; omit for the whole picture"),
    }),
    handler: async (ctx, input) => {
        const { call, render } = await renderStore.render(ctx.db, ctx.user.id, input.id);
        const png = await ctx.storage?.get(renderKeys(render.id).png);
        if (!png) throw new RpcError("NOT_FOUND", `The file of render ${render.id} is missing`);
        const grid = input.tiles ? GRIDS[input.tiles] : null;
        return {
            call,
            render,
            grid,
            images: grid
                ? await tiles(png, grid, grid)
                : [{ row: 0, column: 0, data: await preview(png, DETAIL_SIDE) }],
        };
    },
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
    tool: {
        description:
            "Gives one of the user's renders: its full prompt, settings, seed, size and address, and the picture itself at up to 1568 px on a side. With tiles (2x2 or 3x3), the picture comes cut into that grid instead, each piece at up to 1568 px, to see details a whole view loses (faces, hands, text).",
        annotations: { idempotentHint: true },
        content: (result) => {
            const blocks: ToolContent[] = [{ type: "text", text: details(result.call, result.render) }];
            for (const image of result.images) {
                if (result.grid) blocks.push({ type: "text", text: tileName(image, result.grid) });
                blocks.push({ type: "image", data: image.data, mimeType: "image/jpeg" });
            }
            return blocks;
        },
    },
});
