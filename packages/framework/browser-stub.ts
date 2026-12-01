// What a browser bundle gets for the framework's server-only entries: package.json maps
// their "browser" condition here. The dev plugin (plugins/server-only.ts) and the build
// (build.ts) report it with the importing file before it can load; this throw is the last
// line, for a bundle made without either.
throw new Error(
    "A browser module imports a server-only entry of @numsgil/framework (server, db, testing, routes, build, plugins).",
);
