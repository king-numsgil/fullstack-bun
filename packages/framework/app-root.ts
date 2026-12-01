import { resolve } from "node:path";

/**
 * The environment variable that names the app's folder. `numsgil-dev` sets it, because it
 * starts the dev server from the workspace root (so Bun watches every package) while the
 * app's files stay in the app's folder.
 */
export const APP_ROOT_VARIABLE = "NUMSGIL_APP_ROOT";

/**
 * The app's folder: where `app/routes/`, `server/`, `db/migrations/` and `.data/` are.
 * `NUMSGIL_APP_ROOT` when set (the dev server), otherwise the current directory (every
 * other command runs from the app's folder).
 */
export function appRoot(): string {
    return resolve(process.env[APP_ROOT_VARIABLE] ?? process.cwd());
}
