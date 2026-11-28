import type { RouteProps } from "../../framework/router/router.tsx";

/** The "*" route: renders inside the root layout. */
export default function NotFound(props: RouteProps<"*">) {
    return <p id="not-found">Nothing at /{props.params["*"]}</p>;
}
