/**
 * Spread on a field no browser or password manager should fill (`<input {...noAutofill} />`):
 * a note's property called `Name` is not the reader's name. `autocomplete` covers the
 * browser's own suggestions, which password managers ignore; each of them reads its own
 * attribute instead: Dashlane `data-form-type="other"`, 1Password `data-1p-ignore`, LastPass
 * `data-lpignore`, Bitwarden `data-bwignore`. Checkboxes and file pickers need none of it.
 */
export const noAutofill = {
    autocomplete: "off",
    "data-form-type": "other",
    "data-1p-ignore": "",
    "data-lpignore": "true",
    "data-bwignore": "",
} as const;
