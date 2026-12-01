import { createAuthClient } from "@numsgil/framework/auth/client.ts";
import { rpc } from "@/app/rpc.ts";

/** Signup, login, logout and password change, from the browser (see @numsgil/framework/auth/client.ts). */
export const auth = createAuthClient(rpc);
