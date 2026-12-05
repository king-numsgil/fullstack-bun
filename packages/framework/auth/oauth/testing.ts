// For tests of a protected resource (an MCP server): tokens without the sign-in, which the
// OAuth server's own tests cover.
import type { SQL } from "bun";
import { createGrant } from "./grants.ts";

/**
 * An access token for the user at `resource` (the endpoint's full URL, like
 * `new URL("/mcp", server.url).href`), as if they had signed a client in: a real grant,
 * which `authenticate` accepts, ends and lists like any other.
 */
export async function grantAccessToken(db: SQL, userId: number, resource: string): Promise<string> {
    const issued = await createGrant(
        db,
        {
            userId,
            clientId: "https://client.test/metadata.json",
            clientHost: "client.test",
            scope: "mcp",
            resource,
        },
        3600,
    );
    return issued.accessToken;
}
