import { Title } from "@solidjs/meta";
import { Show } from "solid-js";
import { loginWithDiscord } from "@numsgil/framework/auth/client";
import { css } from "@/styled-system/css";
import { alert, button, panel } from "@/styled-system/recipes";

const styles = {
    box: css({ maxWidth: "narrow", marginInline: "auto", display: "grid", gap: "4" }),
    title: css({ margin: "0" }),
    text: css({ margin: "0", color: "muted" }),
};

/** Why a Discord login came back here (`?error=`), in words. */
const ERRORS: Record<string, string> = {
    denied: "Discord was told no, so nothing happened.",
    expired: "That login took too long or started in another tab. Try again.",
    failed: "Discord didn't answer as expected. Try again in a moment.",
};

/** A path on this site to come back to (`?next=`), as the server would accept it. */
function nextPath(params: URLSearchParams): string | undefined {
    const next = params.get("next");
    return next !== null && /^\/(?![/\\])/.test(next) ? next : undefined;
}

/** /login: through Discord, the only way in. The first login creates the account. */
export default function LoginPage() {
    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");
    const a = alert({ tone: "danger" });

    return (
        <section class={`${panel()} ${styles.box}`}>
            <Title>Log in · numsgil.co</Title>
            <h2 class={styles.title}>Log in</h2>
            <p class={styles.text}>With your Discord account. The first time creates your account here.</p>
            <div>
                <button
                    id="login-discord"
                    type="button"
                    class={button({ tone: "primary" })}
                    onClick={() => loginWithDiscord(nextPath(params))}
                >
                    Log in with Discord
                </button>
            </div>
            <Show when={error}>
                {(code) => (
                    <p class={a.root} role="alert">
                        <b class={a.title}>Couldn't log in</b>
                        <span id="login-error">{ERRORS[code()] ?? ERRORS.failed}</span>
                    </p>
                )}
            </Show>
        </section>
    );
}
