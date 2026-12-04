import { createAuthClient } from "@numsgil/framework/auth/client";
import { rpc } from "@/app/rpc.ts";

/**
 * Logout, from the browser (see @numsgil/framework/auth/client). Logging in is
 * `loginWithDiscord`: the server has no password routes, so signup, login and
 * changePassword here would fail.
 */
export const auth = createAuthClient(rpc);
