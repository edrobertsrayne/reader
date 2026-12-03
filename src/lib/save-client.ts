import { deserialize } from '$app/forms';

export type SaveResult = { ok: true; itemId: string } | { ok: false; message: string };

const FALLBACK_MESSAGE = 'Could not save that URL.';

/**
 * Submits a URL to the existing `/?/save` form action and normalizes the outcome for the dialogs.
 * Never throws: network failures and unreadable responses come back as a message to show.
 */
export async function saveUrl(url: string): Promise<SaveResult> {
	try {
		const body = new FormData();
		body.set('url', url);
		const response = await fetch('/?/save', { method: 'POST', body });
		const result = deserialize<Record<string, unknown>, { message?: string }>(
			await response.text()
		);

		if (result.type === 'failure')
			return { ok: false, message: result.data?.message || FALLBACK_MESSAGE };
		if (result.type !== 'success') return { ok: false, message: FALLBACK_MESSAGE };

		const itemId = result.data?.itemId;
		return { ok: true, itemId: typeof itemId === 'string' ? itemId : '' };
	} catch {
		return { ok: false, message: FALLBACK_MESSAGE };
	}
}
