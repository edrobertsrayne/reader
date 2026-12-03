import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SidebarContent from './SidebarContent.svelte';

function renderSidebar(collapsed = false) {
	return render(SidebarContent, {
		email: 'owner@example.com',
		feeds: [],
		collapsed,
		onCollapse: () => {},
		onSave: () => {},
		onAddFeed: () => {},
		onSignOut: () => {}
	});
}

describe('SidebarContent', () => {
	it('shows the capitalised app name in the expanded sidebar', async () => {
		const { container } = await renderSidebar();

		const wordmarks = [...container.querySelectorAll('span')].filter(
			(span) => span.textContent === 'Reader'
		);
		expect(wordmarks).toHaveLength(1);
		expect(wordmarks[0].className).toContain('font-semibold');
		expect(wordmarks[0].className).toContain('tracking-tight');

		const lowercase = [...container.querySelectorAll('span')].filter(
			(span) => span.textContent === 'reader'
		);
		expect(lowercase).toHaveLength(0);
	});

	it('shows no keyboard shortcut hints in the expanded views nav', async () => {
		const { container } = await renderSidebar();

		const nav = container.querySelector('nav[aria-label="Views"]');
		expect(nav).not.toBeNull();
		expect(nav!.querySelectorAll('kbd')).toHaveLength(0);

		const text = nav!.textContent ?? '';
		for (const hint of ['g i', 'g s', 'g d', 'g p', 'g a']) {
			expect(text).not.toContain(hint);
		}
	});

	it('keeps the views links in the expanded sidebar', async () => {
		const { container } = await renderSidebar();

		const nav = container.querySelector('nav[aria-label="Views"]')!;
		const links = [...nav.querySelectorAll('a')];

		expect(links.map((link) => link.textContent?.trim())).toEqual([
			'Inbox',
			'Saved',
			'Done',
			'Pinned',
			'All'
		]);
		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'/',
			'/saved',
			'/done',
			'/pinned',
			'/all'
		]);
	});

	it('shows no keyboard shortcut hints and keeps the links in the collapsed sidebar', async () => {
		const { container } = await renderSidebar(true);

		const nav = container.querySelector('nav[aria-label="Views"]')!;

		expect(nav.querySelectorAll('kbd')).toHaveLength(0);
		const links = [...nav.querySelectorAll('a')];
		expect(links).toHaveLength(5);
		expect(links.map((link) => link.getAttribute('title'))).toEqual([
			'Inbox',
			'Saved',
			'Done',
			'Pinned',
			'All'
		]);
	});
});
