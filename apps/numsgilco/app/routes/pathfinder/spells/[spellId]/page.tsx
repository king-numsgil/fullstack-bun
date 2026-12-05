import type { RouteProps } from "@numsgil/framework/router";
import { SpellEntry } from "../../_parts/spell-entry.tsx";

/** /pathfinder/spells/:spellId: a spell, in a dialog over the list. */
export default function SpellPage(props: RouteProps<"/pathfinder/spells/:spellId">) {
    return <SpellEntry spellId={props.params.spellId} listPath="/pathfinder/spells" />;
}
