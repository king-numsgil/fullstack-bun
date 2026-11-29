import type { RouteProps } from "@/framework/router/router.tsx";

/** Any URL no other route matches, rendered inside the root layout. */
export default function NotFound(props: RouteProps<"/*">) {
    return <p id="not-found">Nothing at /{props.params["*"]}</p>;
}
