import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { Item } from '#lib/server/db/schema.ts';
import InboxRow from './InboxRow.svelte';

const noop = () => {};

function makeItem(overrides: Partial<Item> = {}): Item {
	return {
		id: 'item-1',
		userId: 'user-1',
		url: 'https://example.com/a',
		normalizedUrl: 'https://example.com/a',
		feedId: null,
		guid: null,
		title: 'Hello',
		author: null,
		siteName: null,
		sourceName: null,
		sourceFaviconPng: null,
		excerpt: null,
		leadImageUrl: null,
		wordCount: 1200,
		publishedAt: null,
		savedAt: null,
		enteredInboxAt: new Date('2026-01-01T00:00:00Z'),
		state: 'inbox',
		snoozeUntil: null,
		doneReason: null,
		doneAt: null,
		pinned: false,
		readAt: null,
		progress: 0,
		extractStatus: 'ok',
		extractError: null,
		createdAt: new Date('2026-01-01T00:00:00Z'),
		updatedAt: new Date('2026-01-01T00:00:00Z'),
		...overrides
	};
}

async function renderRow(item: Item, titleHtml?: string) {
	const { container } = await render(InboxRow, {
		item,
		selected: false,
		bulkMode: false,
		bulkSelected: false,
		onselect: noop,
		onopen: noop,
		ondone: noop,
		onpin: noop,
		oninbox: noop,
		onsnooze: noop,
		titleHtml
	});

	const row = container.querySelector('li[data-testid="inbox-row"]');
	if (!row) throw new Error('InboxRow did not render an <li>');
	// The title span is the only element in the row using the text-md size.
	const title = row.querySelector('span.text-md');
	if (!(title instanceof HTMLElement)) throw new Error('InboxRow did not render a title span');

	return { row, title };
}

describe('InboxRow title weight', () => {
	it('keeps an unread title semibold and marks the row unread', async () => {
		const { row, title } = await renderRow(makeItem({ readAt: null }));

		expect(row.getAttribute('data-read')).toBe('false');
		expect(title.classList.contains('font-semibold')).toBe(true);
		expect(title.classList.contains('font-normal')).toBe(false);
	});

	it('renders a read title at normal weight and marks the row read', async () => {
		const { row, title } = await renderRow(makeItem({ readAt: new Date('2026-01-02T00:00:00Z') }));

		expect(row.getAttribute('data-read')).toBe('true');
		expect(title.classList.contains('font-normal')).toBe(true);
		expect(title.classList.contains('font-semibold')).toBe(false);
	});

	it('applies normal weight to a read title rendered from search titleHtml', async () => {
		const { row, title } = await renderRow(
			makeItem({ readAt: new Date('2026-01-02T00:00:00Z') }),
			'<mark>Hel</mark>lo'
		);

		expect(row.getAttribute('data-read')).toBe('true');
		expect(title.querySelector('mark')?.textContent).toBe('Hel');
		expect(title.classList.contains('font-normal')).toBe(true);
		expect(title.classList.contains('font-semibold')).toBe(false);
	});

	it('keeps the title size the same and dims a seen title to the body colour', async () => {
		const unread = await renderRow(makeItem({ readAt: null }));
		const read = await renderRow(makeItem({ readAt: new Date('2026-01-02T00:00:00Z') }));

		for (const { title } of [unread, read]) {
			expect(title.classList.contains('text-md')).toBe(true);
		}
		expect(unread.title.classList.contains('text-text')).toBe(true);
		expect(read.title.classList.contains('text-body')).toBe(true);
	});
});

describe('InboxRow delete action', () => {
	function rowProps(item: Item, extra: Record<string, unknown> = {}) {
		return {
			item,
			selected: false,
			bulkMode: false,
			bulkSelected: false,
			onselect: noop,
			onopen: noop,
			ondone: noop,
			onpin: noop,
			oninbox: noop,
			onsnooze: noop,
			...extra
		};
	}

	it('renders no Delete button when ondelete is not passed', async () => {
		const { container } = await render(InboxRow, rowProps(makeItem()));

		expect(container.querySelector('[data-triage="delete"]')).toBeNull();
	});

	it('renders a Delete button that calls ondelete and not ondone', async () => {
		const ondelete = vi.fn();
		const ondone = vi.fn();
		const { container } = await render(InboxRow, rowProps(makeItem(), { ondelete, ondone }));

		const button = container.querySelector('[data-triage="delete"]');
		expect(button).not.toBeNull();
		expect(button?.getAttribute('aria-label')).toBe('Delete');
		expect(button?.getAttribute('title')).toBe('Delete…');

		(button as HTMLElement).click();

		expect(ondelete).toHaveBeenCalledTimes(1);
		expect(ondone).toHaveBeenCalledTimes(0);
	});
});

describe('InboxRow swipe action', () => {
	function rowProps(item: Item) {
		return {
			item,
			selected: false,
			bulkMode: false,
			bulkSelected: false,
			onselect: noop,
			onopen: noop,
			ondone: vi.fn(),
			onpin: noop,
			oninbox: vi.fn(),
			onsnooze: noop
		};
	}

	function swipeButton(container: HTMLElement): HTMLButtonElement {
		const button = container.querySelector('li > button[tabindex="-1"]');
		if (!(button instanceof HTMLButtonElement)) {
			throw new Error('InboxRow did not render its revealed swipe button');
		}
		return button;
	}

	it('offers and performs Move to inbox on a done row', async () => {
		const props = rowProps(makeItem({ state: 'done' }));
		const { container } = await render(InboxRow, props);

		const button = swipeButton(container);
		expect(button.getAttribute('aria-label')).toBe('Move to inbox');
		expect(button.textContent).toContain('Move to inbox');

		button.click();

		expect(props.oninbox).toHaveBeenCalledTimes(1);
		expect(props.ondone).toHaveBeenCalledTimes(0);
	});

	it('marks an inbox row done from the revealed button', async () => {
		const props = rowProps(makeItem());
		const { container } = await render(InboxRow, props);

		const button = swipeButton(container);
		expect(button.getAttribute('aria-label')).toBe('Done');

		button.click();

		expect(props.ondone).toHaveBeenCalledTimes(1);
		expect(props.oninbox).toHaveBeenCalledTimes(0);
	});
});
