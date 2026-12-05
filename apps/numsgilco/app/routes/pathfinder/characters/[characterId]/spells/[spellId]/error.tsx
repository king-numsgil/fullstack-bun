import type { ErrorProps } from "@numsgil/framework/router";
import { location } from "@/app/router.ts";
import { EntryError } from "../../../../_parts/entry-error.tsx";

/** A spell that does not exist, over the spellbook (which stays). */
export default function SpellbookSpellError(props: ErrorProps) {
    // The spellbook's path: this one without "/spells/<id>".
    const spellbook = () => location().pathname.replace(/\/spells\/[^/]*$/, "");
    return <EntryError id="spell-error" noun="spell" listPath={spellbook()} listName="the spellbook" {...props} />;
}
