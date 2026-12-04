import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import SnoozeMenu from './SnoozeMenu.svelte';

const OPTIONS = {
	now: '2026-12-03T17:00:00.000Z',
	timezone: 'UTC',
	options: [
		{ preset: 'later', at: '2026-12-03T18:00:00.000Z' },
		{ preset: 'tomorrow', at: '2026-12-04T08:00:00.000Z' }
	]
};

const fetchMock = vi.fn();
const originalMatchMedia = window.matchMedia.bind(window);

function mobileMatchMedia(query: string): MediaQueryList {
	return {
		matches: query === '(max-width: 767px)',
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false
	} as MediaQueryList;
}

beforeEach(() => {
	fetchMock.mockReset();
	fetchMock.mockResolvedValue(
		new Response(JSON.stringify(OPTIONS), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		})
	);
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
	window.matchMedia = originalMatchMedia;
	document.querySelectorAll('[role="dialog"]').forEach((node) => node.remove());
});

describe('SnoozeMenu phone sheet', () => {
	beforeEach(() => {
		window.matchMedia = (query: string) => mobileMatchMedia(query);
	});

	it('opens a bottom sheet with the item context and resolved times', async () => {
		const onselect = vi.fn();
		const screen = await render(SnoozeMenu, {
			onselect,
			itemTitle: 'Why slow software feels faster',
			sourceName: 'Field Notes'
		});

		await screen.getByRole('button', { name: 'Snooze' }).click();

		await expect.element(page.getByText('Why slow software feels faster')).toBeVisible();
		await expect.element(page.getByText('Later today')).toBeVisible();
		await expect.element(page.getByText('18:00')).toBeVisible();
		await expect.element(page.getByText('Tomorrow')).toBeVisible();
		await expect.element(page.getByText('Fri 08:00')).toBeVisible();
		await expect.element(page.getByText('Pick a date and time…')).toBeVisible();

		await page.getByRole('button', { name: /Later today/ }).click();
		expect(onselect).toHaveBeenCalledTimes(1);
		expect(onselect.mock.calls[0][0]).toBeInstanceOf(Date);
	});

	it('closes from the full-width cancel button', async () => {
		const screen = await render(SnoozeMenu, { onselect: vi.fn() });
		await screen.getByRole('button', { name: 'Snooze' }).click();
		await expect.element(page.getByText('Later today')).toBeVisible();

		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect.element(page.getByText('Later today')).not.toBeInTheDocument();
	});
});
