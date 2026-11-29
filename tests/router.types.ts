// Compile-time checks for router types. Each "expect error" directive below
// fails `bun check` if its line stops being a type error. Never executed.
import type { navigate as appNavigate } from "@/app/router.ts";
import { route, type Params, type RoutePaths, type RouteProps } from "@/framework/router/router.tsx";

declare const navigate: typeof appNavigate;

export function hrefChecks() {
    navigate("/");
    navigate("/todos");
    navigate("/todos/12");
    navigate("/todos?filter=done");
    navigate("/todos/12#notes");
    // @ts-expect-error: no route matches
    navigate("/todoz");
    // @ts-expect-error: no route matches
    navigate("/users/12");
}

export function paramChecks() {
    const two: Params<"/a/:x/b/:y"> = { x: "1", y: "2" };
    const none: Params<"/about"> = {};
    const rest: Params<"/files/*"> = { "*": "a/b.txt" };
    // @ts-expect-error: the param is called id
    const wrongName: Params<"/todos/:id"> = { todo: "1" };
    return { two, none, rest, wrongName };
}

export function nestingChecks() {
    // Written inline, as in app/routes.ts: the case that needs NoInfer in route().
    const tree = route({
        path: "/",
        component: () => null,
        children: [
            route({ path: "", component: () => null }),
            route({
                path: "users",
                component: () => null,
                children: [
                    route({ path: ":name", component: () => null }),
                    route({ path: "new", component: () => null }),
                ],
            }),
        ],
    });
    const paths: RoutePaths<typeof tree>[] = ["/", "/users/:name", "/users/new"];
    // @ts-expect-error: a layout with children only matches through them
    const layoutOnly: RoutePaths<typeof tree> = "/users";
    return { paths, layoutOnly };
}

export function pageWithChildrenChecks() {
    const tree = route({
        path: "/",
        component: () => null,
        children: [
            route({
                path: "spells",
                component: () => null,
                page: true,
                children: [route({ path: ":id", component: () => null })],
            }),
        ],
    });
    // A page with children matches its own URL too.
    const paths: RoutePaths<typeof tree>[] = ["/spells", "/spells/:id"];
    // @ts-expect-error: the root is a layout without a "" child
    const root: RoutePaths<typeof tree> = "/";
    return { paths, root };
}

export function componentChecks() {
    const ok = route({ path: "/todos/:id", component: (props: RouteProps<"/todos/:id">) => props.params.id });
    // @ts-expect-error: the component reads params of a different path
    const mismatch = route({ path: "/users/:name", component: (props: RouteProps<"/todos/:id">) => props.params.id });
    const withData = route({
        path: "/x/:id",
        load: () => 42,
        component: (props: RouteProps<"/x/:id", number>) => props.data.toFixed(),
    });
    // @ts-expect-error: the loader returns a number, the component wants a string
    const wrongData = route({ path: "/y", load: () => 42, component: (props: RouteProps<"/y", string>) => props.data });
    return { ok, mismatch, withData, wrongData };
}
