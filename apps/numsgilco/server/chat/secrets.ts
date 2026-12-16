// Provider keys at rest: AES-GCM under a key derived from CHAT_SECRET (any long random
// text in .env). Stored as 12 bytes of IV followed by the cipher's output. A key is only ever
// decrypted to call its provider; the browser sees its last 4 characters.

/** Encrypts and decrypts provider keys. */
export interface Secrets {
    seal(plain: string): Promise<Uint8Array>;
    open(sealed: Uint8Array): Promise<string>;
}

const IV_BYTES = 12;

/** From a secret's text: its SHA-256 is the AES key, so any length works. */
export function createSecrets(secret: string): Secrets {
    if (secret.length < 16) {
        throw new Error("CHAT_SECRET must be at least 16 characters (a long random string)");
    }
    const keyPromise = crypto.subtle
        .digest("SHA-256", new TextEncoder().encode(secret))
        .then((digest) => crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]));
    return {
        async seal(plain) {
            const key = await keyPromise;
            const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
            const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
            const sealed = new Uint8Array(IV_BYTES + cipher.byteLength);
            sealed.set(iv);
            sealed.set(new Uint8Array(cipher), IV_BYTES);
            return sealed;
        },
        async open(sealed) {
            const key = await keyPromise;
            // Copies: the database hands back views whose buffer WebCrypto's types refuse.
            const iv = sealed.slice(0, IV_BYTES);
            const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed.slice(IV_BYTES));
            return new TextDecoder().decode(plain);
        },
    };
}

/** From CHAT_SECRET, or null without one (the chat then refuses to store keys). */
export function secretsFromEnv(): Secrets | null {
    const secret = process.env.CHAT_SECRET;
    return secret ? createSecrets(secret) : null;
}

/** What the browser sees of a key. */
export const keyHint = (key: string): string => key.slice(-4);
