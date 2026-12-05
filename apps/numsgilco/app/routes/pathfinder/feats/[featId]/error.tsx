import type { ErrorProps } from "@numsgil/framework/router";
import { EntryError } from "../../_parts/entry-error.tsx";

/** A feat that does not exist (an old link, or one removed by an import). The list stays. */
export default function FeatError(props: ErrorProps) {
    return <EntryError id="feat-error" noun="feat" listPath="/pathfinder/feats" {...props} />;
}
