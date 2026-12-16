// What the chat's parameter form and the server both need (the browser cannot import server/).

/**
 * `reasoning_effort`'s values across providers, least to most: OpenAI's names, and Z.AI's `max`
 * (GLM-5.3, 5.3-Flash and 5.4 take low, high and max, max by default: checked in Z.AI's API
 * reference, 2026-12-16). A model given one it lacks answers with an error.
 */
export const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
