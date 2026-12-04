import * as z from "zod";
import { history } from "@/server/history.ts";
import { noteId } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.notes.history.get({ noteId, version })`: one version, its text and how it renders now (owner and editors). */
export default authed.query({
    input: z.object({ noteId, version: z.number().int().min(1) }),
    handler: (ctx, input) => history.get(ctx.db, ctx.user, input.noteId, input.version),
});
