import { createAuthClient } from "@numsgil/framework/auth/client";
import { rpc } from "@/app/rpc.ts";

/** Signup, login, logout and password change, from the browser (see @numsgil/framework/auth/client). */
export const auth = createAuthClient(rpc);
