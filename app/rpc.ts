import { createRpcClient } from "@/framework/rpc/client.ts";
import type { procedures } from "@/server/api.gen.ts";

/** One connection for the whole app; module-level, so it survives hot reloads of components. */
export const rpc = createRpcClient<typeof procedures>();
