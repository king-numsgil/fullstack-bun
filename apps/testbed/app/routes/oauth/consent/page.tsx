import { Title } from "@solidjs/meta";
import { createSignal, Loading, Show } from "solid-js";
import { createOAuthConsent, type ConsentRequest } from "@numsgil/framework/auth/client";
import { RpcError } from "@numsgil/framework/errors";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, panel } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    box: css({ maxWidth: "narrow", marginInline: "auto", display: "grid", gap: "4" }),
    title: css({ margin: "0" }),
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
};

const consent = createOAuthConsent();

/**
 * /oauth/consent?request=<id>: an OAuth client (Claude) asks to act as the user. The
 * framework's /oauth/authorize sends the browser here; answering sends it back to the client.
 */
export default function ConsentPage() {
    const id = new URLSearchParams(location.search).get("request") ?? "";
    const me = createLiveQuery(rpc, "auth.me");
    const [asked, setAsked] = createSignal<ConsentRequest | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const a = alert({ tone: "danger" });

    consent
        .get(id)
        .then(setAsked, (failure: unknown) =>
            setError(failure instanceof RpcError ? failure.message : "This sign-in request could not be read"),
        );

    async function answer(allow: boolean) {
        setBusy(true);
        setError(null);
        try {
            location.assign(await consent.answer(id, allow));
        } catch (failure) {
            setError(failure instanceof RpcError ? failure.message : "Something went wrong");
            setBusy(false);
        }
    }

    const here = () => `/oauth/consent?request=${encodeURIComponent(id)}`;

    return (
        <section class={`${panel()} ${styles.box}`}>
            <Title>Allow access</Title>
            <Show when={asked()}>
                {(request) => (
                    <>
                        <h2 class={styles.title}>
                            Allow <span id="consent-client">{request().client.host}</span> to act as you?
                        </h2>
                        <Show when={request().client.name}>{(name) => <p>It calls itself “{name()}”.</p>}</Show>
                        <p>It will be able to do anything you can do in this app, until you revoke it.</p>
                        <Loading fallback={null}>
                            <Show
                                when={me()}
                                fallback={
                                    <p id="consent-login">
                                        <Link href={`/login?next=${encodeURIComponent(here())}`}>Log in</Link> to
                                        answer.
                                    </p>
                                }
                            >
                                {(user) => (
                                    <>
                                        <p>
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
