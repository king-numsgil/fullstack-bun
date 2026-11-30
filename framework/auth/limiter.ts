// Counts attempts (failed logins, signups) per key, in memory.

export interface AttemptLimiter {
    /** Whether any of the keys has reached the limit in the current window. */
    blocked(keys: readonly string[]): boolean;
    /** Counts one attempt against each key. */
    hit(keys: readonly string[]): void;
    /** Forgets a key's attempts (a successful login clears its username's). */
    clear(key: string): void;
}

export interface AttemptLimiterOptions {
    /** Attempts allowed per key and window. Default 10. */
    max?: number;
    /** Default 15 minutes. */
    windowMs?: number;
}

/**
 * Allows `max` attempts per key in a window that starts with the key's first attempt.
 * Kept in memory: a restart forgets everything, and several server processes would each
 * count on their own. Enough to slow down guessing against one server.
 */
export function createAttemptLimiter(options: AttemptLimiterOptions = {}): AttemptLimiter {
    const max = options.max ?? 10;
    const windowMs = options.windowMs ?? 15 * 60_000;
    const counts = new Map<string, { count: number; resetAt: number }>();

    const current = (key: string, now: number) => {
        const entry = counts.get(key);
        if (entry && entry.resetAt <= now) {
            counts.delete(key);
            return undefined;
        }
        return entry;
    };

    return {
        blocked(keys) {
            const now = Date.now();
            return keys.some((key) => (current(key, now)?.count ?? 0) >= max);
        },
        hit(keys) {
            const now = Date.now();
            if (counts.size > 10_000) {
                // Drop expired entries now and then, so the map cannot grow without end.
                for (const key of counts.keys()) {
                    current(key, now);
                }
            }
            for (const key of keys) {
                const entry = current(key, now);
                if (entry) {
                    entry.count++;
                } else {
                    counts.set(key, { count: 1, resetAt: now + windowMs });
                }
            }
        },
        clear(key) {
            counts.delete(key);
        },
    };
}
