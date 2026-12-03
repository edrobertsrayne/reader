import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteItem } from './triage-client.ts';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: vi.fn() }));

const fetchMock = vi.fn();

beforeEach(() => {
	fetchMock.mockReset();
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
