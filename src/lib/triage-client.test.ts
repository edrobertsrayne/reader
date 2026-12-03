import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteItem, showUndoToast } from './triage-client.ts';

const mocks = vi.hoisted(() => {
	const toast = Object.assign(vi.fn(), {
		success: vi.fn(),
		info: vi.fn(),
		dismiss: vi.fn()
	});
	return { invalidateAll: vi.fn(), toast };
});

vi.mock('$app/navigation', () => ({ invalidateAll: mocks.invalidateAll }));
vi.mock('svelte-sonner', () => ({ toast: mocks.toast }));
vi.mock('#lib/components/ToastNeutralIcon.svelte', () => ({ default: {} }));

const fetchMock = vi.fn();

beforeEach(() => {
	fetchMock.mockReset();
	mocks.invalidateAll.mockReset();
	mocks.toast.mockReset();
	mocks.toast.success.mockReset();
	mocks.toast.info.mockReset();
	mocks.toast.dismiss.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

function respond(status: number, body: unknown = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

describe('deleteItem', () => {
	it('calls DELETE on the item route and reports deleted', async () => {
		fetchMock.mockResolvedValue(respond(200, { ok: true }));

		expect(await deleteItem('id/one')).toBe('deleted');
		expect(fetchMock).toHaveBeenCalledWith('/api/items/id%2Fone', { method: 'DELETE' });
	});

	it('reports missing for a 404', async () => {
		fetchMock.mockResolvedValue(respond(404, { message: 'Article not found' }));

		expect(await deleteItem('gone')).toBe('missing');
	});

	it('reports failed for any other status', async () => {
		fetchMock.mockResolvedValue(respond(500, { message: 'Nope' }));

		expect(await deleteItem('id')).toBe('failed');
	});

	it('reports failed when the request throws', async () => {
		fetchMock.mockRejectedValue(new Error('offline'));

		expect(await deleteItem('id')).toBe('failed');
	});
});

describe('showUndoToast', () => {
	it('shows a done message as a success toast with a token undo action', () => {
		mocks.toast.success.mockReturnValue('toast-1');
		showUndoToast('3 items moved to Done', 'token-1');

		expect(mocks.toast.success).toHaveBeenCalledTimes(1);
		expect(mocks.toast).not.toHaveBeenCalled();

		const [message, options] = mocks.toast.success.mock.calls[0] as [
			string,
			{ duration: number; action?: { label: string; onClick: () => void } }
		];
		expect(message).toBe('3 items moved to Done');
		expect(options.duration).toBe(8000);
		expect(options.action?.label).toBe('Undo');
	});

	it('shows other actions with a neutral icon and no action without a token', () => {
		showUndoToast('Snoozed until Fri 08:00', null);

		expect(mocks.toast).toHaveBeenCalledTimes(1);
		expect(mocks.toast.success).not.toHaveBeenCalled();

		const [message, options] = mocks.toast.mock.calls[0] as [
			string,
			{ icon?: unknown; action?: unknown }
		];
		expect(message).toBe('Snoozed until Fri 08:00');
		expect(options.icon).toBeDefined();
		expect(options.action).toBeUndefined();
	});

	it('undoes with the token and dismisses the toast', async () => {
		mocks.toast.success.mockReturnValue('toast-1');
		fetchMock.mockResolvedValue(respond(200, { ok: true }));

		showUndoToast('Moved to Done', 'token-1');
		const options = mocks.toast.success.mock.calls[0][1] as {
			action: { onClick: () => void };
		};
		options.action.onClick();

		await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalledTimes(1));
		expect(fetchMock).toHaveBeenCalledWith(
			'/api/triage/undo',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ token: 'token-1' })
			})
		);
		await vi.waitFor(() => expect(mocks.toast.dismiss).toHaveBeenCalledWith('toast-1'));
	});
});
