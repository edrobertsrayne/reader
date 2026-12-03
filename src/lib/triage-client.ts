import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import type { SnoozePreset } from '#lib/snooze.ts';

export type TriageAction = 'done' | 'inbox' | 'snooze' | 'pin';

export type TriageResult = {
	undoToken: string | null;
	changed: number;
	pinned?: boolean;
};

const TOAST_CLASSES = {
	toast:
		'flex items-center gap-3 rounded-lg border border-border bg-bg px-3.5 py-2.5 text-text shadow-lg',
	title: 'text-[13px] text-text',
	content: 'flex-1',
	actionButton:
		'ml-2 h-7 rounded-md border border-border bg-bg px-2.5 text-[12px] font-medium text-accent hover:bg-hover focus:outline-none'
};

/** Applies one triage action to one or many items. Returns null when the request failed. */
export async function triage(
	action: TriageAction,
	ids: string[],
	until?: Date
): Promise<TriageResult | null> {
	try {
		const response = await fetch('/api/triage', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action, ids, until: until?.toISOString() })
		});
		if (!response.ok) return null;
		return (await response.json()) as TriageResult;
	} catch {
		return null;
	}
}

async function requestUndo(token?: string): Promise<boolean> {
	try {
		const response = await fetch('/api/triage/undo', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(token ? { token } : {})
		});
		if (!response.ok) return false;

		await invalidateAll();
		return true;
	} catch {
		return false;
	}
}

/** Undoes the most recent action, which is what `z` does (and works after a reload). */
export function undoLatest(): Promise<boolean> {
	return requestUndo();
}

/** Shows an 8-second undo toast tied to the action's server token. */
export function showUndoToast(message: string, token: string | null): void {
	const id = toast(message, {
		duration: 8000,
		classes: TOAST_CLASSES,
		action: token
			? {
					label: 'Undo',
					onClick: () => {
						void requestUndo(token).then((done) => {
							if (done) toast.dismiss(id);
						});
					}
				}
			: undefined
	});
}

function formatWhen(at: Date): string {
	return new Intl.DateTimeFormat(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(at);
}

/** The toast copy for a triage action, shared by the lists and search results. */
export function triageMessage(
	action: TriageAction,
	count: number,
	until?: Date,
	pinned?: boolean
): string {
	const multiple = count > 1 ? `${count} items ` : '';
	switch (action) {
		case 'done':
			return count > 1 ? `${count} items moved to Done` : 'Moved to Done';
		case 'snooze':
			return until ? `Snoozed until ${formatWhen(until)}` : 'Snoozed';
		case 'pin':
			if (pinned) return multiple ? `${multiple}pinned` : 'Pinned';
			return multiple ? `${multiple}unpinned` : 'Unpinned';
		case 'inbox':
			return count > 1 ? `${count} items moved to Inbox` : 'Moved to Inbox';
	}
}

export type SnoozeOptionsResponse = {
	now: string;
	timezone: string;
	options: Array<{ preset: SnoozePreset; at: string }>;
};

export async function fetchSnoozeOptions(): Promise<SnoozeOptionsResponse | null> {
	try {
		const response = await fetch('/api/triage/snooze');
		if (!response.ok) return null;
		return (await response.json()) as SnoozeOptionsResponse;
	} catch {
		return null;
	}
}

/** The next inbox item after `afterId`, used to keep reading after marking one done. */
export async function nextInboxItem(afterId: string): Promise<{ id: string } | null> {
	try {
		const response = await fetch(`/api/items/next?after=${encodeURIComponent(afterId)}`);
		if (!response.ok) return null;
		const body = (await response.json()) as { item: { id: string } | null };
		return body.item;
	} catch {
		return null;
	}
}

/**
 * Permanently deletes one item. `missing` means the item was already gone, so callers treat it the
 * same as `deleted`; only `failed` keeps the item on screen.
 */
export async function deleteItem(id: string): Promise<'deleted' | 'missing' | 'failed'> {
	try {
		const response = await fetch(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
		if (response.ok) return 'deleted';
		if (response.status === 404) return 'missing';
		return 'failed';
	} catch {
		return 'failed';
	}
}
