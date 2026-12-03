import { goto, invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';
import { toast } from 'svelte-sonner';
import { showUndoToast } from '#lib/triage-client.ts';

/** The feed fields the reader's Unsubscribe button needs. */
export type FeedTarget = {
	id: string;
	kind: 'rss' | 'email';
	title: string;
};

/** The undo-toast copy for an unsubscribed feed. */
function unsubscribeMessage(feed: FeedTarget, name: string): string {
	return feed.kind === 'email'
		? `Unsubscribed from ${name}. Future email from this sender will be dropped.`
		: `Unsubscribed from ${name}`;
}

/**
 * Unsubscribes through the existing `unsubscribe` action and shows the undo toast. `leave` sends
 * the user to the inbox, for an entry point that leaves the feed's items unreachable.
 * Returns false, after an error toast, when the request failed.
 */
export async function unsubscribeFromFeed(
	feed: FeedTarget,
	options: { leave: boolean }
): Promise<boolean> {
	let result: Record<string, unknown>;
	try {
		const response = await fetch(`/api/feeds/${feed.id}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action: 'unsubscribe' })
		});
		if (!response.ok) {
			toast.error(`Could not unsubscribe from ${feed.title}.`);
			return false;
		}
		result = (await response.json()) as Record<string, unknown>;
	} catch {
		toast.error(`Could not unsubscribe from ${feed.title}.`);
		return false;
	}

	const name = typeof result.title === 'string' ? result.title : feed.title;
	const token = typeof result.undoToken === 'string' ? result.undoToken : null;
	showUndoToast(unsubscribeMessage(feed, name), token);

	if (options.leave) await goto(resolve('/(app)'));
	await invalidateAll();
	return true;
}
