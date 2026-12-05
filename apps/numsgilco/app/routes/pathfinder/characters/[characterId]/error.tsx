import type { ErrorProps } from "@numsgil/framework/router";
import { EntryError } from "../../_parts/entry-error.tsx";

/** A character that does not exist, or someone else's (NOT_FOUND either way). */
export default function CharacterError(props: ErrorProps) {
    return (
        <EntryError
            id="character-error"
            noun="character"
            listPath="/pathfinder/characters"
            listName="your spellbooks"
            {...props}
        />
    );
}
