import { Title } from "@solidjs/meta";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { panel } from "@/styled-system/recipes";
import { rpc } from "@/app/rpc.ts";

const styles = {
    name: css({ margin: "0" }),
    hint: css({ color: "muted", margin: "0" }),
};

/** /pathfinder/characters/:characterId: a character, plainly, until the spellbook is ported. */
export default function CharacterPage(props: RouteProps<"/pathfinder/characters/:characterId">) {
    const character = createLiveQuery(rpc, "characters.get", () => ({ id: props.params.characterId }));
    return (
        <article id="character" class={panel()}>
            <Title>{character().name} · numsgil.co</Title>
            <h3 class={styles.name}>{character().name}</h3>
            <p class={styles.hint}>
                {character().className} {character().level}
            </p>
        </article>
    );
}
