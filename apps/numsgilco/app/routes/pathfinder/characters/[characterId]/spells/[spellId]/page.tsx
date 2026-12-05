import type { RouteProps } from "@numsgil/framework/router";
import { SpellEntry } from "../../../../_parts/spell-entry.tsx";

/** /pathfinder/characters/:characterId/spells/:spellId: a spell, in a dialog over the spellbook. */
export default function SpellbookSpellPage(props: RouteProps<"/pathfinder/characters/:characterId/spells/:spellId">) {
    return (
        <SpellEntry spellId={props.params.spellId} listPath={`/pathfinder/characters/${props.params.characterId}`} />
    );
}
