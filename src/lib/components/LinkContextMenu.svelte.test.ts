import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';
import { registerShortcut } from '#lib/keyboard.ts';
import { menuLink } from '#lib/link-menu.ts';
import LinkContextMenu from './LinkContextMenu.svelte';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	toast: Object.assign(vi.fn(), { error: vi.fn() })
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/paths', () => ({
	resolve: (_route: string, params: { id: string }) => `/item/${params.id}`
}));
vi.mock('svelte-sonner', () => ({ toast: mocks.toast }));
// `deserialize` needs SvelteKit's client transport, which a unit test never initializes. The
// component's own request/success/failure handling still runs for real against this shim.
vi.mock('$app/forms', () => ({
	deserialize: (text: string) => JSON.parse(text) as { type: string; data?: unknown }
}));

const SAVE_OK = JSON.stringify({
	type: 'success',
	status: 200,
	data: { ok: true, itemId: 'id-1' }
});
const SAVE_FAIL = JSON.stringify({
	type: 'failure',
	status: 400,
	data: { message: 'That is a feed, not an article.' }
});

const ARTICLE_URL = 'https://site.com/post';
const WEB_HREF = 'https://target.example/page';

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
let savePlan: 'ok' | 'fail' = 'ok';
let openSpy: MockInstance<typeof window.open>;

let scroller: HTMLDivElement;
let container: HTMLDivElement;
let webLink: HTMLAnchorElement;
let relativeLink: HTMLAnchorElement;
let mailLink: HTMLAnchorElement;
let anchorLink: HTMLAnchorElement;
let paragraph: HTMLParagraphElement;
let outsideLink: HTMLAnchorElement;

function buildFixture() {
	scroller = document.createElement('div');
	scroller.style.overflow = 'auto';
	scroller.style.height = '80px';

	container = document.createElement('div');

	webLink = document.createElement('a');
	webLink.href = WEB_HREF;
	webLink.textContent = 'web';

	relativeLink = document.createElement('a');
	relativeLink.setAttribute('href', '/relative');
	relativeLink.textContent = 'relative';

	mailLink = document.createElement('a');
	mailLink.setAttribute('href', 'mailto:a@b.c');
	mailLink.textContent = 'mail';

	anchorLink = document.createElement('a');
	anchorLink.setAttribute('href', '#section');
	anchorLink.textContent = 'anchor';

	paragraph = document.createElement('p');
	paragraph.textContent = 'plain words';

	container.append(webLink, relativeLink, mailLink, anchorLink, paragraph);
	scroller.append(container);

	outsideLink = document.createElement('a');
	outsideLink.href = 'https://outside.example/';
	outsideLink.textContent = 'outside';

	document.body.append(scroller, outsideLink);
}

type FetchCall = { url: string; body: FormData | null };

function saveCalls(): FetchCall[] {
	return fetchMock.mock.calls
		.map(([input, init]) => ({
			url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
			body: init?.body instanceof FormData ? init.body : null
		}))
		.filter((call) => call.url === '/?/save');
}

function rightClick(target: Element, init: MouseEventInit = {}): MouseEvent {
	const event = new MouseEvent('contextmenu', {
		bubbles: true,
		cancelable: true,
		clientX: 120,
		clientY: 240,
		...init
	});
	target.dispatchEvent(event);
	return event;
}

function menuItems(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

function menuLabels(): string[] {
	return menuItems().map((item) => item.textContent?.trim() ?? '');
}

function flush(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 20));
}

/** Mounts the menu against the fixture, then opens it on the given link. */
async function openMenuOn(target: Element = webLink): Promise<MouseEvent> {
	await render(LinkContextMenu, { container, baseUrl: ARTICLE_URL });
	const event = rightClick(target);
	await expect.element(page.getByTestId('link-menu')).toBeVisible();
	return event;
}

async function press(key: string, init: KeyboardEventInit = {}): Promise<void> {
	// A real key press lands on whatever inside the menu has focus, or on the menu itself.
	const menu = document.querySelector<HTMLElement>('[role="menu"]');
	const active = document.activeElement as HTMLElement | null;
	const target = (menu && active && menu.contains(active) ? active : menu) ?? document.body;
	target.dispatchEvent(
		new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
	);
	await flush();
}

beforeEach(() => {
	buildFixture();
	savePlan = 'ok';
	fetchMock.mockReset();
	fetchMock.mockImplementation((input) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		if (url === '/?/save') {
			return Promise.resolve(
				new Response(savePlan === 'ok' ? SAVE_OK : SAVE_FAIL, {
					status: savePlan === 'ok' ? 200 : 400
				})
			);
		}
		return Promise.reject(new Error(`Unexpected fetch: ${url}`));
	});
	vi.stubGlobal('fetch', fetchMock);
	mocks.goto.mockReset();
	mocks.toast.mockReset();
	mocks.toast.error.mockReset();
	openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	openSpy.mockRestore();
	scroller.remove();
	outsideLink.remove();
	document.querySelectorAll('[role="menu"]').forEach((node) => node.remove());
});

describe('menuLink', () => {
	it('returns the anchor a context-menu event happened on', () => {
		expect(menuLink(webLink, container)).toBe(webLink);
	});

	it('returns null for content that is not inside a link', () => {
		expect(menuLink(paragraph, container)).toBeNull();
		expect(menuLink(document.body, container)).toBeNull();
	});

	it('returns null for a link outside the article body', () => {
		expect(menuLink(outsideLink, container)).toBeNull();
	});
});

describe('LinkContextMenu', () => {
	it('replaces the native menu on an http(s) link with the three actions in order', async () => {
		const event = await openMenuOn();

		expect(event.defaultPrevented).toBe(true);
		expect(menuLabels()).toEqual(['Open in new tab', 'Open in reader', 'Save to inbox']);
	});

	it('leaves Shift plus right-click to the browser', async () => {
		await render(LinkContextMenu, { container, baseUrl: ARTICLE_URL });

		const event = rightClick(webLink, { shiftKey: true });
		await flush();

		expect(event.defaultPrevented).toBe(false);
		expect(document.querySelector('[role="menu"]')).toBeNull();
	});

	it('leaves links the menu cannot act on to the browser', async () => {
		await render(LinkContextMenu, { container, baseUrl: ARTICLE_URL });

		for (const target of [mailLink, anchorLink, paragraph]) {
			const event = rightClick(target);
			await flush();

			expect(event.defaultPrevented).toBe(false);
			expect(document.querySelector('[role="menu"]')).toBeNull();
		}
	});

	it('does not intercept a link outside the article body', async () => {
		await render(LinkContextMenu, { container, baseUrl: ARTICLE_URL });

		const event = rightClick(outsideLink);
		await flush();

		expect(event.defaultPrevented).toBe(false);
		expect(document.querySelector('[role="menu"]')).toBeNull();
	});

	it('opens a new tab for the clicked link without saving it', async () => {
		await openMenuOn();

		await page.getByRole('menuitem', { name: 'Open in new tab' }).click();

		expect(openSpy).toHaveBeenCalledWith(WEB_HREF, '_blank', 'noopener,noreferrer');
		expect(saveCalls()).toHaveLength(0);
	});

	it('saves the clicked link to the inbox and stays on the page', async () => {
		await openMenuOn();

		await page.getByRole('menuitem', { name: 'Save to inbox' }).click();
		await expect.poll(() => saveCalls().length).toBe(1);

		const [call] = saveCalls();
		expect(call.body?.get('url')).toBe(WEB_HREF);
		expect(mocks.toast).toHaveBeenCalledWith('Saved to inbox');
		expect(mocks.goto).not.toHaveBeenCalled();
	});

	it('reports a failed save and stays on the page', async () => {
		savePlan = 'fail';
		await openMenuOn();

		await page.getByRole('menuitem', { name: 'Save to inbox' }).click();

		await expect.poll(() => mocks.toast.error.mock.calls.length).toBe(1);
		expect(mocks.toast.error).toHaveBeenCalledWith('That is a feed, not an article.');
		expect(mocks.goto).not.toHaveBeenCalled();
	});

	it('opens the clicked link in the reader after saving it', async () => {
		await openMenuOn();

		await page.getByRole('menuitem', { name: 'Open in reader' }).click();

		await expect.poll(() => mocks.goto.mock.calls.length).toBe(1);
		expect(saveCalls()).toHaveLength(1);
		expect(saveCalls()[0].body?.get('url')).toBe(WEB_HREF);
		expect(mocks.goto).toHaveBeenCalledWith('/item/id-1');
	});

	it('reports a failed save instead of navigating', async () => {
		savePlan = 'fail';
		await openMenuOn();

		await page.getByRole('menuitem', { name: 'Open in reader' }).click();

		await expect.poll(() => mocks.toast.error.mock.calls.length).toBe(1);
		expect(mocks.toast.error).toHaveBeenCalledWith('That is a feed, not an article.');
		expect(mocks.goto).not.toHaveBeenCalled();
	});

	it('re-targets an open menu when another link is right-clicked', async () => {
		await openMenuOn();
		rightClick(relativeLink);
		await expect.poll(() => menuItems().length).toBe(3);

		await page.getByRole('menuitem', { name: 'Save to inbox' }).click();
		await expect.poll(() => saveCalls().length).toBe(1);
		expect(saveCalls()[0].body?.get('url')).toBe('https://site.com/relative');
	});

	it('moves the highlight with the arrow keys and activates it with Enter', async () => {
		await openMenuOn();

		await press('ArrowDown');
		await press('ArrowDown');
		await press('Enter');

		await expect.poll(() => saveCalls().length).toBe(1);
		expect(mocks.goto).toHaveBeenCalledWith('/item/id-1');
	});

	it('closes on Escape and returns focus to the right-clicked link', async () => {
		await openMenuOn();

		await press('Escape');
		await expect.element(page.getByTestId('link-menu')).not.toBeInTheDocument();

		expect(document.activeElement).toBe(webLink);
		expect(webLink.isConnected).toBe(true);
	});

	it('does not run global shortcuts for keys pressed inside the menu', async () => {
		const spy = vi.fn();
		const unregister = registerShortcut('Escape', spy);

		try {
			await openMenuOn();
			await press('Escape');
			await expect.element(page.getByTestId('link-menu')).not.toBeInTheDocument();

			expect(spy).not.toHaveBeenCalled();
		} finally {
			unregister();
		}
	});

	it('closes on an outside pointerdown', async () => {
		await openMenuOn();

		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		await expect.element(page.getByTestId('link-menu')).not.toBeInTheDocument();
	});

	it('closes when the article scroller scrolls', async () => {
		await openMenuOn();

		scroller.dispatchEvent(new Event('scroll'));
		await expect.element(page.getByTestId('link-menu')).not.toBeInTheDocument();
	});
});
