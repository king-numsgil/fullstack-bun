import { Title } from "@solidjs/meta";
import { createSignal, Show } from "solid-js";
import { RpcError } from "@numsgil/framework/errors";
import { css } from "@/styled-system/css";
import { alert, button, field, panel } from "@/styled-system/recipes";
import { auth } from "@/app/auth.ts";
import { navigate } from "@/app/router.ts";

const styles = {
    box: css({ maxWidth: "narrow", marginInline: "auto" }),
    title: css({ margin: "0" }),
    form: css({ display: "grid", gap: "4" }),
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
};

function messageFor(error: unknown): string {
    if (error instanceof RpcError) {
        const details = (error.issues ?? []).map((issue) => `${issue.path.join(".")}: ${issue.message}`);
        return details.length > 0 ? details.join("; ") : error.message;
    }
    return "Something went wrong";
}

/** `?next=`, where to go after logging in, when it is a path on this site (never another site). */
function nextPath(): string | null {
    const next = new URLSearchParams(location.search).get("next") ?? "";
    return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}

/** /login: log in, or create an account with the same two fields. `?next=` says where to go after. */
export default function LoginPage() {
    const [username, setUsername] = createSignal("");
    const [password, setPassword] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const f = field();
    const a = alert({ tone: "danger" });

    async function submit(action: "login" | "signup") {
        setBusy(true);
        setError(null);
        try {
            await auth[action](username(), password());
            const next = nextPath();
            if (next === null) {
                navigate("/todos");
            } else {
                // Any path, so not a typed route: a full page load.
                location.assign(next);
            }
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <section class={`${panel()} ${styles.box}`}>
            <Title>Log in</Title>
            <h2 class={styles.title}>Log in</h2>
            <form
                class={styles.form}
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit("login");
                }}
            >
                <div class={f.root}>
                    <label class={f.label} for="login-username">
                        Username
                    </label>
                    <input
                        id="login-username"
                        autocomplete="username"
                        value={username()}
                        onInput={(event) => setUsername(event.currentTarget.value)}
                    />
                </div>
                <div class={f.root}>
                    <label class={f.label} for="login-password">
                        Password
                    </label>
                    <input
                        id="login-password"
                        type="password"
                        autocomplete="current-password"
                        value={password()}
                        onInput={(event) => setPassword(event.currentTarget.value)}
                    />
                </div>
                <div class={styles.buttons}>
                    <button id="login-submit" type="submit" class={button({ tone: "primary" })} disabled={busy()}>
                        Log in
                    </button>
                    <button id="signup-submit" type="button" disabled={busy()} onClick={() => void submit("signup")}>
                        Sign up
                    </button>
                </div>
            </form>
            <Show when={error()}>
                <p class={a.root} role="alert">
                    <b class={a.title}>Couldn't log in</b>
                    <span id="login-error">{error()}</span>
                </p>
            </Show>
        </section>
    );
}
