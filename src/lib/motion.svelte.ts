import { cubicOut } from 'svelte/easing';

/**
 * Motion helpers shared by components. CSS durations come from the `--d-*` variables in
 * `routes/motion.css`; this module serves the JavaScript side (Svelte transitions, shared elements).
 */

/** The item whose title and icon currently carry a view-transition name (see `sharedName`). */
export const motion = $state<{ sharedId: string | null; readerScrollTop: number | null }>({
	sharedId: null,
	readerScrollTop: null
});

let restoreResolve: (() => void) | null = null;

/**
 * Arms the reader's scroll restore for a navigation into it. A view transition awaits the returned
 * promise before capturing the incoming page, so a partly read article is never captured at its top.
 * A newer navigation resolves the previous wait; the reader always resolves its own after mounting.
 */
export function prepareReaderRestore(): Promise<void> {
	finishReaderRestore();
	motion.readerScrollTop = null;
	const { promise, resolve } = Promise.withResolvers<void>();
	restoreResolve = resolve;
	return promise;
}

/** Called by the reader after applying the saved scroll position. */
export function finishReaderRestore(): void {
	restoreResolve?.();
	restoreResolve = null;
}

export function reducedMotion(): boolean {
	return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A duration in milliseconds, or 0 when the user asked for reduced motion. */
export function ms(base: number): number {
	return reducedMotion() ? 0 : base;
}

/** Svelte transition that closes a row's height and fades it, so the list below closes the gap. */
export function collapse(node: HTMLElement, { duration }: { duration: number }) {
	const height = node.getBoundingClientRect().height;
	return {
		duration,
		easing: cubicOut,
		css: (t: number) => `height:${t * height}px;opacity:${t};overflow:hidden;`
	};
}

/**
 * `view-transition-name` for an item's title or icon. Names must be unique in a page, so only the
 * item in `motion.sharedId` has them: set `motion.sharedId` before navigating, clear it afterwards.
 */
export function sharedName(id: string, part: 'title' | 'icon'): string {
	return motion.sharedId === id ? `vt-${part}` : 'none';
}
