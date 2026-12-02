// Small line icons, drawn in the text's color (currentColor) and hidden from screen
// readers: the button or link around one names what it does (aria-label).

/** Three lines: opens a menu. */
export function MenuIcon(props: { size?: number }) {
    const size = () => props.size ?? 18;
    return (
        <svg width={size()} height={size()} viewBox="0 0 18 18" aria-hidden="true">
            <path d="M2 4h14M2 9h14M2 14h14" stroke="currentColor" stroke-width="2" fill="none" />
        </svg>
    );
}

/** A chevron pointing right; rotate it a quarter turn to point down (an open branch). */
export function ChevronIcon(props: { size?: number; class?: string }) {
    const size = () => props.size ?? 12;
    return (
        <svg class={props.class} width={size()} height={size()} viewBox="0 0 12 12" aria-hidden="true">
            <path d="M4 2l4 4-4 4" stroke="currentColor" stroke-width="1.75" fill="none" stroke-linejoin="round" />
        </svg>
    );
}

/** A pencil: edits or renames what it stands next to. */
export function PencilIcon(props: { size?: number }) {
    const size = () => props.size ?? 16;
    return (
        <svg width={size()} height={size()} viewBox="0 0 16 16" aria-hidden="true">
            <path
                d="M10.5 2.5l3 3L5 14H2v-3l8.5-8.5zM9 4l3 3"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
                fill="none"
            />
        </svg>
    );
}
