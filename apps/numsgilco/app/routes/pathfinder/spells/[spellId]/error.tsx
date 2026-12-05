import type { ErrorProps } from "@numsgil/framework/router";
import { EntryError } from "../../_parts/entry-error.tsx";

/** A spell that does not exist (an old link, or one removed by an import). The list stays. */
export default function SpellError(props: ErrorProps) {
    return <EntryError id="spell-error" noun="spell" listPath="/pathfinder/spells" {...props} />;
}
