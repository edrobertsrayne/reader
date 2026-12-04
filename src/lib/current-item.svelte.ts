export type CurrentItem = {
	id: string;
	title: string;
	sourceName: string | null;
	url: string;
	pinned: boolean;
};

let item = $state<CurrentItem | null>(null);

/**
 * The item the command palette acts on. `value` is a getter so components that read it in markup
 * or a `$derived` stay reactive; `setCurrentItem` is the only writer.
 */
export const currentItem = {
	get value(): CurrentItem | null {
		return item;
	}
};

/** Sets (or clears, with `null`) the item the palette's Item group acts on. */
export function setCurrentItem(next: CurrentItem | null): void {
	item = next;
}
