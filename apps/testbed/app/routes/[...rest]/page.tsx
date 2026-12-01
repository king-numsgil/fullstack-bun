import type { RouteProps } from "@numsgil/framework/router/router.tsx";
import { alert } from "@/styled-system/recipes";

/** Any URL no other route matches, rendered inside the root layout. */
export default function NotFound(props: RouteProps<"/*">) {
    const a = alert({ tone: "warning" });
    return (
        <div class={a.root}>
            <b class={a.title}>Not found</b>
            <span id="not-found">Nothing at /{props.params["*"]}</span>
        </div>
    );
}
