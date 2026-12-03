import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { ASKED_KEY } from '#lib/clipboard-prompt.ts';
import ClipboardPrompt from './ClipboardPrompt.svelte';

const mocks = vi.hoisted(() => ({ invalidateAll: vi.fn(), toast: vi.fn() }));

vi.mock('$app/navigation', () => ({ invalidateAll: mocks.invalidateAll }));
vi.mock('svelte-sonner', () => ({ toast: mocks.toast }));
// `deserialize` needs SvelteKit's client transport, which a unit test never initializes. The
// component's own request/success/failure handling still runs for real against this shim.
vi.mock('$app/forms', () => ({
	deserialize: (text: string) => JSON.parse(text) as { type: string; data?: unknown }
}));

type LookupPlan = 'saved' | 'unsaved' | 'reject' | { status: number };
type FetchCall = { url: string; body: FormData | null };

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

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

/** Routes the component's two requests: the read-only lookup and the save action. */
function installFetch(
	plan: LookupPlan | (() => LookupPlan),
	save: 'ok' | 'fail' = 'ok'
): FetchCall[] {
	const calls: FetchCall[] = [];

	fetchMock.mockImplementation((input, init) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		calls.push({ url, body: init?.body instanceof FormData ? init.body : null });

		if (url.startsWith('/api/items/lookup')) {
			const current = typeof plan === 'function' ? plan() : plan;
			if (current === 'reject') return Promise.reject(new TypeError('Failed to fetch'));
			if (typeof current === 'object')
				return Promise.resolve(new Response('{}', { status: current.status }));

			return Promise.resolve(
				new Response(JSON.stringify({ saved: current === 'saved' }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
			);
		}

		if (url === '/?/save') {
			return Promise.resolve(
				new Response(save === 'ok' ? SAVE_OK : SAVE_FAIL, {
					status: save === 'ok' ? 200 : 400
				})
			);
		}

		throw new Error(`Unexpected fetch: ${url}`);
	});

	return calls;
}

function lookupCalls(calls: FetchCall[]): FetchCall[] {
	return calls.filter((call) => call.url.startsWith('/api/items/lookup'));
}

function saveCalls(calls: FetchCall[]): FetchCall[] {
	return calls.filter((call) => call.url === '/?/save');
}

function setClipboard(value: unknown): void {
	Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
}

function clipboardReturning(text: string) {
	const readText = vi.fn().mockResolvedValue(text);
	setClipboard({ readText });
	return readText;
}

function askedStore(): string[] {
	return JSON.parse(localStorage.getItem(ASKED_KEY) ?? '[]') as string[];
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 30));
}

let errorSpy: MockInstance<typeof console.error>;
let warnSpy: MockInstance<typeof console.warn>;

beforeEach(() => {
	localStorage.clear();
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	mocks.invalidateAll.mockReset();
	mocks.toast.mockReset();
	setClipboard(undefined);
	errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	errorSpy.mockRestore();
	warnSpy.mockRestore();
	vi.unstubAllGlobals();
	document.querySelectorAll('[data-state="open"][role="dialog"]').forEach((node) => node.remove());
});

describe('ClipboardPrompt', () => {
	it('offers the copied URL when it mounts', async () => {
		const readText = clipboardReturning(' https://example.com/one ');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);

		await expect.element(page.getByText('Add to inbox?', { exact: true })).toBeVisible();
		await expect.element(page.getByText('https://example.com/one', { exact: true })).toBeVisible();
		expect(readText).toHaveBeenCalled();
		expect(lookupCalls(calls)).toHaveLength(1);
		expect(askedStore()).toContain('https://example.com/one');
	});

	it('checks again when the window regains focus', async () => {
		const readText = clipboardReturning('https://example.com/first');
		installFetch('unsaved');

		await render(ClipboardPrompt);
		await expect.element(page.getByRole('dialog')).toBeVisible();
		await page.getByRole('button', { name: 'Dismiss' }).click();
		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();

		readText.mockResolvedValue('https://example.com/second');
		window.dispatchEvent(new Event('focus'));

		await expect
			.element(page.getByText('https://example.com/second', { exact: true }))
			.toBeVisible();
	});

	it('fails silently when the clipboard read is rejected', async () => {
		const readText = vi
			.fn()
			.mockRejectedValue(new DOMException('Clipboard access denied', 'NotAllowedError'));
		setClipboard({ readText });
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(readText).toHaveBeenCalled();
		expect(calls).toHaveLength(0);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(errorSpy).not.toHaveBeenCalled();
		expect(warnSpy).not.toHaveBeenCalled();
		expect(mocks.toast).not.toHaveBeenCalled();
	});

	it('fails silently when the clipboard API is missing', async () => {
		setClipboard(undefined);
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(calls).toHaveLength(0);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(errorSpy).not.toHaveBeenCalled();
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it('fails silently when readText is missing', async () => {
		setClipboard({});
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(calls).toHaveLength(0);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(errorSpy).not.toHaveBeenCalled();
	});

	it('ignores clipboard text that is not a single http(s) URL', async () => {
		const readText = clipboardReturning('just some words, not a link');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(readText).toHaveBeenCalled();
		expect(calls).toHaveLength(0);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('does not offer a URL it has already asked about', async () => {
		localStorage.setItem(ASKED_KEY, JSON.stringify(['https://example.com/already-asked']));
		const readText = clipboardReturning('https://example.com/already-asked');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(readText).toHaveBeenCalled();
		expect(calls).toHaveLength(0);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('does not offer a URL that is already saved, and remembers it', async () => {
		clipboardReturning('https://example.com/known');
		const calls = installFetch('saved');

		await render(ClipboardPrompt);
		await vi.waitFor(() => expect(lookupCalls(calls)).toHaveLength(1));
		await flush();

		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(askedStore()).toContain('https://example.com/known');

		window.dispatchEvent(new Event('focus'));
		await flush();
		expect(lookupCalls(calls)).toHaveLength(1);
	});

	it.each([
		['a rejected request', 'reject'],
		['a 500 response', { status: 500 }],
		['a 401 response', { status: 401 }]
	] as Array<[string, LookupPlan]>)(
		'fails silently and does not mark the URL after %s',
		async (_label, failure) => {
			const text = `https://example.com/failure-${JSON.stringify(failure)}`;
			clipboardReturning(text);
			let plan: LookupPlan = failure;
			const calls = installFetch(() => plan);

			await render(ClipboardPrompt);
			await vi.waitFor(() => expect(lookupCalls(calls)).toHaveLength(1));
			await flush();

			expect(document.querySelector('[role="dialog"]')).toBeNull();
			expect(errorSpy).not.toHaveBeenCalled();

			// Not marked as asked, so the next focus retries and can offer it.
			plan = 'unsaved';
			window.dispatchEvent(new Event('focus'));
			await expect.element(page.getByText(text, { exact: true })).toBeVisible();
		}
	);

	it('waits while another dialog is open instead of interrupting it', async () => {
		const blocker = document.createElement('div');
		blocker.setAttribute('role', 'dialog');
		blocker.dataset.state = 'open';
		document.body.append(blocker);

		const readText = clipboardReturning('https://example.com/blocked');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await flush();

		expect(readText).not.toHaveBeenCalled();
		expect(calls).toHaveLength(0);

		blocker.remove();
		window.dispatchEvent(new Event('focus'));
		await expect
			.element(page.getByText('https://example.com/blocked', { exact: true }))
			.toBeVisible();
	});

	it('runs one lookup when mount and focus fire together', async () => {
		clipboardReturning('https://example.com/racing');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		window.dispatchEvent(new Event('focus'));
		await flush();

		expect(lookupCalls(calls)).toHaveLength(1);
		await expect.element(page.getByRole('dialog')).toBeVisible();
	});

	it('saves through the existing action and confirms the save', async () => {
		clipboardReturning(' https://example.com/save-me ');
		const calls = installFetch('unsaved', 'ok');

		await render(ClipboardPrompt);
		await expect.element(page.getByRole('dialog')).toBeVisible();

		await page.getByRole('button', { name: 'Add to inbox' }).click();

		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
		await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalled());
		expect(mocks.toast).toHaveBeenCalledWith('Saved to inbox');

		const saves = saveCalls(calls);
		expect(saves).toHaveLength(1);
		expect(saves[0].body?.get('url')).toBe('https://example.com/save-me');
	});

	it('keeps the dialog open and shows the save error', async () => {
		clipboardReturning('https://example.com/feed.xml');
		installFetch('unsaved', 'fail');

		await render(ClipboardPrompt);
		await expect.element(page.getByRole('dialog')).toBeVisible();

		await page.getByRole('button', { name: 'Add to inbox' }).click();

		await expect.element(page.getByRole('alert')).toBeVisible();
		await expect
			.element(page.getByRole('alert'))
			.toHaveTextContent('That is a feed, not an article.');
		await expect.element(page.getByRole('dialog')).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Add to inbox' })).toBeEnabled();
		expect(mocks.invalidateAll).not.toHaveBeenCalled();
	});

	it('closes on dismiss without saving, and does not reopen on focus', async () => {
		clipboardReturning('https://example.com/dismissed');
		const calls = installFetch('unsaved');

		await render(ClipboardPrompt);
		await expect.element(page.getByRole('dialog')).toBeVisible();

		await page.getByRole('button', { name: 'Dismiss' }).click();
		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();

		window.dispatchEvent(new Event('focus'));
		await flush();

		expect(saveCalls(calls)).toHaveLength(0);
		expect(lookupCalls(calls)).toHaveLength(1);
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});
});
