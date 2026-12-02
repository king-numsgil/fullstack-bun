// The local Postgres for development and tests: the real Postgres binaries that the
// embedded-postgres package installs for this platform, driven with Postgres's own
// initdb and pg_ctl. Production never loads this file: it connects to DATABASE_URL.
import { SQL } from "bun";
import { existsSync } from "node:fs";
import { lstat, readFile, rm, symlink } from "node:fs/promises";
import { arch, platform, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { appRoot } from "../app-root.ts";

export interface LocalPostgresOptions {
    /** Where the cluster's files live, kept between runs. Default ".data/postgres" (git-ignored), in the app's folder. */
    dataDir?: string;
    /** Default 55432: not Postgres's usual 5432, so it never collides with an installed server. */
    port?: number;
}

export interface LocalPostgres {
    /** The connection URL of one of the cluster's databases. */
    url(database: string): string;
    /** Stops the server if this process started it. One that was already running is left alone. */
    stop(): Promise<void>;
}

// Local only: the server listens on 127.0.0.1.
const USER = "postgres";
const PASSWORD = "postgres";

interface Binaries {
    initdb: string;
    pg_ctl: string;
}

/** The paths of initdb and pg_ctl from @embedded-postgres/<platform>-<arch>. */
async function binaries(): Promise<Binaries> {
    const os = platform() === "win32" ? "windows" : platform();
    const name = `@embedded-postgres/${os}-${arch()}`;
    const loaded: unknown = await import(name).catch(() => {
        throw new Error(`No Postgres binaries for this platform: ${name} is not installed.`);
    });
    if (
        typeof loaded === "object" &&
        loaded !== null &&
        "initdb" in loaded &&
        "pg_ctl" in loaded &&
        typeof loaded.initdb === "string" &&
        typeof loaded.pg_ctl === "string"
    ) {
        // The package's root, above native/bin/initdb.
        await linkLibraries(resolve(loaded.initdb, "../../.."));
        return { initdb: loaded.initdb, pg_ctl: loaded.pg_ctl };
    }
    throw new Error(`${name} does not export the paths of initdb and pg_ctl.`);
}

/**
 * Creates the shared-library links the binaries load through (`libpq.so.5` to
 * `libpq.so.5.18`) when they are missing. npm packages cannot hold symlinks, so the
 * package lists them in `native/pg-symlinks.json` for its postinstall to create, and Bun
 * does not run dependencies' postinstalls. The list is empty on Windows.
 */
async function linkLibraries(packageRoot: string): Promise<void> {
    const list: unknown = await readFile(join(packageRoot, "native", "pg-symlinks.json"), "utf8").then(
        (text) => JSON.parse(text),
        () => [],
    );
    if (!Array.isArray(list)) {
        return;
    }
    for (const entry of list) {
        if (
            typeof entry !== "object" ||
            entry === null ||
            !("source" in entry) ||
            !("target" in entry) ||
            typeof entry.source !== "string" ||
            typeof entry.target !== "string"
        ) {
            continue;
        }
        const target = resolve(packageRoot, entry.target);
        const exists = await lstat(target).then(
            () => true,
            () => false,
        );
        if (exists) {
            continue;
        }
        // Relative, as the postinstall makes them. EEXIST: another process made it first.
        await symlink(relative(dirname(target), resolve(packageRoot, entry.source)), target).catch((error: unknown) => {
            if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) {
                throw error;
            }
        });
    }
}

/**
 * Runs a Postgres tool to completion; throws with its output when it fails.
 * `server` is for `pg_ctl start`: the server it launches inherits its stdout and stderr
 * and keeps them open, so they are discarded (reading them would never finish).
 * On Windows, `windowsHide` gives pg_ctl a hidden console of its own, which the server
 * inherits: Ctrl+C in the terminal does not reach it. `detached` would too, but then the
 * `cmd` that pg_ctl starts the server through opens a visible console window. Either way
 * the server outlives this process, even killed: Bun's job object lets grandchildren break
 * away. On Linux and macOS, pg_ctl itself puts the server in a session of its own
 * (`setsid`), out of the terminal's process group, so Ctrl+C does not reach it there either.
 */
async function run(command: string[], server = false): Promise<void> {
    if (server) {
        const code = await Bun.spawn(command, { stdio: ["ignore", "ignore", "ignore"], windowsHide: true }).exited;
        if (code !== 0) {
            throw new Error(`${command.slice(0, 2).join(" ")} exited with ${code}`);
        }
        return;
    }
    const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
    const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
    ]);
    if (code !== 0) {
        throw new Error(`${command.slice(0, 2).join(" ")} exited with ${code}\n${stderr || stdout}`.trim());
    }
}

async function answers(url: string): Promise<boolean> {
    const sql = new SQL(url, { max: 1, connectionTimeout: 2 });
    try {
        await sql`select 1`;
        return true;
    } catch {
        return false;
    } finally {
        await sql.close();
    }
}

/**
 * Starts the local Postgres, creating its cluster the first time (a few seconds, once),
 * and resolves once it answers queries. When a Postgres already answers on the port
 * (the dev server's, or one left running by a crash), it is reused instead.
 *
 * The server runs on its own, outside this process: `stop()` shuts it down cleanly
 * (`pg_ctl stop`), and one left running is picked up by the next start. Ctrl+C and a
 * killed process do not reach it; only `stop()` does.
 *
 * Its log is `<dataDir>.log`, beside the cluster: inside it, the server holds the file
 * open, and on Windows the fsync pass of crash recovery then retries it for 30 seconds.
 */
export async function startLocalPostgres(options: LocalPostgresOptions = {}): Promise<LocalPostgres> {
    const dataDir = resolve(appRoot(), options.dataDir ?? ".data/postgres");
    const logFile = `${dataDir}.log`;
    const port = options.port ?? 55432;
    const url = (database: string) => `postgres://${USER}:${PASSWORD}@127.0.0.1:${port}/${database}`;

    if (await answers(url("postgres"))) {
        return { url, stop: async () => undefined };
    }

    const { initdb, pg_ctl } = await binaries();
    if (!existsSync(join(dataDir, "PG_VERSION"))) {
        console.log(`db: creating the local Postgres cluster in ${dataDir} (once, a few seconds)`);
        const passwordFile = join(tmpdir(), `fullstack-bun-pg-${process.pid}.pw`);
        await Bun.write(passwordFile, PASSWORD);
        try {
            await run([
                initdb,
                `--pgdata=${dataDir}`,
                `--username=${USER}`,
                `--pwfile=${passwordFile}`,
                "--auth=scram-sha-256",
                "--encoding=UTF8",
                // Sorts and compares text the same way on every machine, whatever its OS locale.
                "--locale-provider=builtin",
                "--builtin-locale=C.UTF-8",
            ]);
        } finally {
            await rm(passwordFile, { force: true });
        }
    }
    // Nothing answers on the port, so a postmaster.pid here was left by a server that
    // crashed or was killed, and would stop this one from starting.
    await rm(join(dataDir, "postmaster.pid"), { force: true });
    await run(
        [
            pg_ctl,
            "start",
            `--pgdata=${dataDir}`,
            `--log=${logFile}`,
            // fsync=off: the cluster only holds dev and test data, which an OS crash may
            // corrupt; a killed server is still safe. With fsync on, the checkpoint the first
            // DROP DATABASE forces took 4.4s on WSL2's virtual disk, past test hooks' 5s.
            `--options=-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`,
            "--wait",
            // Crash recovery after a killed server can take a while on a large cluster.
            "--timeout=120",
        ],
        true,
    ).catch((error: unknown) => {
        throw new Error(`Local Postgres did not start; see ${logFile}\n${String(error)}`);
    });

    if (!(await answers(url("postgres")))) {
        throw new Error(`Local Postgres started but does not answer on port ${port}; see ${logFile}`);
    }
    return {
        url,
        // "fast": rolls back open transactions and disconnects clients, then shuts down
        // cleanly, waiting for every server process to exit.
        stop: () => run([pg_ctl, "stop", `--pgdata=${dataDir}`, "--mode=fast", "--wait"]),
    };
}

const DATABASE_NAME = /^[a-z_][a-z0-9_]*$/;

/** Database names are written into SQL, so only plain lowercase identifiers are accepted. */
export function checkDatabaseName(name: string): string {
    if (!DATABASE_NAME.test(name)) {
        throw new Error(`"${name}" is not a valid database name here: use lowercase letters, digits and _.`);
    }
    return name;
}

/** Creates the database unless it exists. `admin` is a connection to another database of the cluster. */
export async function ensureDatabase(admin: SQL, name: string): Promise<void> {
    const [existing] = await admin<{ datname: string }[]>`select datname from pg_database where datname = ${name}`;
    if (!existing) {
        await admin.unsafe(`create database ${checkDatabaseName(name)}`);
    }
}
