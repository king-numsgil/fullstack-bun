/**
 * The Numsgil mark: a goblin king's crown. It draws in `currentColor`, so set the color on
 * it or its parent (the app bar uses `gold`). Decorative: hidden from screen readers, so
 * put the name next to it as text.
 */
export function Crown(props: { class?: string; size?: number }) {
    const width = () => props.size ?? 24;
    return (
        <svg
            class={props.class}
            viewBox="0 0 24 18"
            width={width()}
            height={(width() * 18) / 24}
            aria-hidden="true"
        >
            <path d="M2 16 L3.5 4 L8.5 10 L12 1.5 L15.5 10 L20.5 4 L22 16 Z" fill="currentColor" />
        </svg>
    );
}
