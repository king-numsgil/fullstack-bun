// Renders (image generation) in notes: ![[render:<id>]] shows one, by the render's own id
// (one image, not its call). Like the rules, its target has a `:`, which note titles cannot.
// Shared by the server (rendering) and the editor.

const RENDER = /^render:([0-9A-HJKMNP-TV-Z]{26})$/i;

/** The render a link's target names (`render:01J...`), its id in capitals; null otherwise. */
export function renderTarget(target: string): string | null {
    const match = RENDER.exec(target.trim());
    return match ? match[1]!.toUpperCase() : null;
}
