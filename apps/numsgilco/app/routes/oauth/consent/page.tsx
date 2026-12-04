import { Title } from "@solidjs/meta";
import { createSignal, Loading, Show } from "solid-js";
import { createOAuthConsent, loginWithDiscord, type ConsentRequest } from "@numsgil/framework/auth/client";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, panel } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    box: css({ maxWidth: "narrow", marginInline: "auto", display: "grid", gap: "4" }),
    title: css({ margin: "0" }),
    text: css({ margin: "0" }),
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
};

const consent = createOAuthConsent();

/**
 * /oauth/consent?request=<id>: an OAuth client (Claude, for the MCP) asks to act as the
 * user. The framework's /oauth/authorize sends the browser here; answering sends it back to
 * the client. Logged out, the Discord login comes back here.
 */
export default function ConsentPage() {
    const id = new URLSearchParams(window.location.search).get("request") ?? "";
    const me = createLiveQuery(rpc, "auth.me");
    const [asked, setAsked] = createSignal<ConsentRequest | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const a = alert({ tone: "danger" });

    consent.get(id).then(setAsked, (failure: unknown) => setError(messageFor(failure)));

    async function answer(allow: boolean) {
        setBusy(true);
        setError(null);
        try {
            window.location.assign(await consent.answer(id, allow));
        } catch (failure) {
            setError(messageFor(failure));
            setBusy(false);
        }
    }

    const here = () => `/oauth/consent?request=${encodeURIComponent(id)}`;

    return (
        <section class={`${panel()} ${styles.box}`}>
            <Title>Allow access · numsgil.co</Title>
            <Show when={asked()}>
                {(request) => (
                    <>
                        <h2 class={styles.title}>
                            Allow <span id="consent-client">{request().client.host}</span> to act as you?
                        </h2>
                        <Show when={request().client.name}>
                            {(name) => <p class={styles.text}>It calls itself “{name()}”.</p>}
                        </Show>
                        <p class={styles.text}>
                            It will be able to read and change everything you can here, until you revoke it.
                        </p>
                        <Loading fallback={null}>
                            <Show
                                when={me()}
                                fallback={
                                    <div class={styles.buttons}>
                                        <button
                                            id="consent-login"
                                            type="button"
                                            class={button({ tone: "primary" })}
                                            onClick={() => loginWithDiscord(here())}
                                        >
                                            Log in with Discord to answer
                                        </button>
                                        <button
                                            id="consent-deny"
                                            type="button"
                                            disabled={busy()}
                                            onClick={() => void answer(false)}
                                        >
                                            Deny
                                        </button>
                                    </div>
                                }
                            >
                                {(user) => (
                                    <>
                                        <p class={styles.text}>
                                            You are logged in as <b>{user().username}</b>.
                                        </p>
                                        <div class={styles.buttons}>
                                            <button
                                                id="consent-allow"
                                                type="button"
                                                class={button({ tone: "primary" })}
                                                disabled={busy()}
                                                onClick={() => void answer(true)}
                                            >
                                                Allow
                                            </button>
                                            <button
                                                id="consent-deny"
                                                type="button"
                                                disabled={busy()}
                                                onClick={() => void answer(false)}
                                            >
                                                Deny
                                            </button>
                                        </div>
                                    </>
                                )}
                            </Show>
                        </Loading>
                    </>
                )}
            </Show>
            <Show when={error()}>
                <p class={a.root} role="alert">
                    <b class={a.title}>Couldn't continue</b>
                    <span id="consent-error">{error()}</span>
                </p>
            </Show>
        </section>
    );
}
