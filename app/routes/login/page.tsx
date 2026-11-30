import { Title } from "@solidjs/meta";
import { createSignal, Show } from "solid-js";
import { RpcError } from "@/framework/rpc/errors.ts";
import { css } from "@/styled-system/css";
import { auth } from "@/app/auth.ts";
import { navigate } from "@/app/router.ts";

const styles = {
    form: css({ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "2" }),
    buttons: css({ display: "flex", gap: "2" }),
};

function messageFor(error: unknown): string {
    if (error instanceof RpcError) {
        const details = (error.issues ?? []).map((issue) => `${issue.path.join(".")}: ${issue.message}`);
        return details.length > 0 ? details.join("; ") : error.message;
    }
    return "Something went wrong";
}

/** /login: log in, or create an account with the same two fields. */
export default function LoginPage() {
    const [username, setUsername] = createSignal("");
    const [password, setPassword] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);

    async function submit(action: "login" | "signup") {
        setBusy(true);
        setError(null);
        try {
            await auth[action](username(), password());
            navigate("/todos");
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <section>
            <Title>Log in</Title>
            <form
                class={styles.form}
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit("login");
                }}
            >
                <label>
                    Username{" "}
                    <input
                        id="login-username"
                        autocomplete="username"
                        value={username()}
                        onInput={(event) => setUsername(event.currentTarget.value)}
                    />
                </label>
                <label>
                    Password{" "}
                    <input
                        id="login-password"
                        type="password"
                        autocomplete="current-password"
                        value={password()}
                        onInput={(event) => setPassword(event.currentTarget.value)}
                    />
                </label>
                <div class={styles.buttons}>
                    <button id="login-submit" type="submit" disabled={busy()}>
                        Log in
                    </button>
                    <button id="signup-submit" type="button" disabled={busy()} onClick={() => void submit("signup")}>
                        Sign up
                    </button>
                </div>
            </form>
            <Show when={error()}>
                <p id="login-error" role="alert">
                    {error()}
                </p>
            </Show>
        </section>
    );
}
