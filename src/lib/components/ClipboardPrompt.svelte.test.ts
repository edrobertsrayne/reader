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

type LookupBody = Record<string, unknown>;
type LookupPlan =
	| 'saved'
	| 'unsaved'
	| 'page'
	| 'reject'
	| { status: number; body?: LookupBody }
	| { body: LookupBody };
type FeedPlan =
	'subscribed' | 'duplicate' | 'pending' | 'reject' | { status: number; body?: unknown };
type FetchCall = {
	url: string;
	method: string;
	body: FormData | null;
	json: unknown;
	headers: Record<string, string> | null;
};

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

const FEED_URL = 'https://example.com/feed-two.xml';
const KNOWN_FEED_URL = 'https://example.com/known-feed.xml';
const BOTH_BODY: LookupBody = {
	saved: false,
	feed: { url: FEED_URL, title: 'Site Feed' },
	isFeed: false
};

let releaseFeed: (() => void) | null = null;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function buildFeedResponse(plan: FeedPlan): Response | Promise<Response> {
	if (plan === 'reject') return Promise.reject<Response>(new TypeError('Failed to fetch'));
	if (plan === 'pending') {
		return new Promise<Response>((resolve) => {
			releaseFeed = () =>
				resolve(jsonResponse({ status: 'subscribed', feed: { title: 'Site Feed' } }));
		});
	}
	if (typeof plan === 'object') {
		return new Response(JSON.stringify(plan.body ?? {}), { status: plan.status });
	}
	if (plan === 'duplicate') {
		return jsonResponse({ status: 'duplicate', title: 'Site Feed', id: 'feed-1' });
	}
	return jsonResponse({
		status: 'subscribed',
		feed: { id: 'feed-1', title: 'Site Feed' },
		imported: 3
	});
}

function buildLookupResponse(plan: LookupPlan): Response | Promise<Response> {
	if (plan === 'reject') return Promise.reject<Response>(new TypeError('Failed to fetch'));
	if (plan === 'saved') return jsonResponse({ saved: true });
	if (plan === 'unsaved') return jsonResponse({ saved: false });
	if (plan === 'page') return jsonResponse({ saved: false, feed: null, isFeed: false });
	if (typeof plan === 'object' && 'body' in plan) return jsonResponse(plan.body);
	if (typeof plan === 'object') return new Response('{}', { status: plan.status });
	return jsonResponse({ saved: false });
}

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

/** Routes the component's three requests: the lookup, the save action and the feed subscribe. */
function installFetch(
	plan: LookupPlan | (() => LookupPlan),
	save: 'ok' | 'fail' = 'ok',
	feedPlan: FeedPlan = 'subscribed'
): FetchCall[] {
	const calls: FetchCall[] = [];

	fetchMock.mockImplementation((input, init) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		const rawBody = init?.body;
		let json: unknown = null;
		if (typeof rawBody === 'string') {
			try {
				json = JSON.parse(rawBody) as unknown;
			} catch {
				json = null;
			}
		}
		calls.push({
			url,
			method: init?.method ?? 'GET',
			body: rawBody instanceof FormData ? rawBody : null,
			json,
			headers: (init?.headers as Record<string, string> | undefined) ?? null
		});

		if (url.startsWith('/api/items/lookup')) {
			const current = typeof plan === 'function' ? plan() : plan;
			return Promise.resolve(buildLookupResponse(current));
		}

		if (url === '/api/feeds') {
			return Promise.resolve(buildFeedResponse(feedPlan));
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

function feedCalls(calls: FetchCall[]): FetchCall[] {
	return calls.filter((call) => call.url === '/api/feeds');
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
	releaseFeed = null;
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

	describe('feed detection', () => {
		it('shows the page-or-feed choice when the page advertises a feed', async () => {
			clipboardReturning('https://example.com/article');
			installFetch({ body: BOTH_BODY });

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Save page or add feed?', { exact: true })).toBeVisible();
			await expect
				.element(
					page.getByText(
						'You have a link copied, and its site has a feed. Save this page to your inbox, or subscribe to the feed?',
						{ exact: true }
					)
				)
				.toBeVisible();
			await expect.element(page.getByText('Feed: Site Feed', { exact: true })).toBeVisible();
			await expect.element(page.getByRole('button', { name: 'Add feed' })).toBeVisible();
			await expect.element(page.getByRole('button', { name: 'Add to inbox' })).toBeVisible();
			await expect.element(page.getByRole('button', { name: 'Add to inbox' })).toHaveFocus();
		});

		it('labels the feed with its hostname when it has no title', async () => {
			clipboardReturning('https://example.com/hostname');
			installFetch({
				body: {
					saved: false,
					feed: { url: 'https://www.example.com/feed.xml', title: null },
					isFeed: false
				}
			});

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Feed: example.com', { exact: true })).toBeVisible();
		});

		it('shows the unchanged page prompt for an old response without a feed field', async () => {
			clipboardReturning('https://example.com/old-shape');
			installFetch('unsaved');

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Add to inbox?', { exact: true })).toBeVisible();
			expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Add feed');
		});

		it('shows the unchanged page prompt when feed is null', async () => {
			clipboardReturning('https://example.com/no-feed');
			installFetch('page');

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Add to inbox?', { exact: true })).toBeVisible();
		});

		it('treats a malformed feed field as no feed', async () => {
			clipboardReturning('https://example.com/malformed-feed');
			installFetch({ body: { saved: false, feed: { url: 5 }, isFeed: false } });

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Add to inbox?', { exact: true })).toBeVisible();
			expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Add feed');
		});

		it('subscribes through /api/feeds and confirms it', async () => {
			clipboardReturning('https://example.com/subscribe');
			const calls = installFetch({ body: BOTH_BODY });

			await render(ClipboardPrompt);
			await expect.element(page.getByRole('button', { name: 'Add feed' })).toBeVisible();

			await page.getByRole('button', { name: 'Add feed' }).click();

			await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
			await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalled());
			expect(mocks.toast).toHaveBeenCalledWith('Subscribed to Site Feed');

			const posts = feedCalls(calls);
			expect(posts).toHaveLength(1);
			expect(posts[0].method).toBe('POST');
			expect(posts[0].json).toEqual({ feedUrl: FEED_URL });
			expect(posts[0].headers?.['content-type']).toBe('application/json');
			expect(saveCalls(calls)).toHaveLength(0);
		});

		it('closes and toasts when the feed is already subscribed', async () => {
			clipboardReturning('https://example.com/duplicate');
			installFetch({ body: BOTH_BODY }, 'ok', 'duplicate');

			await render(ClipboardPrompt);
			await page.getByRole('button', { name: 'Add feed' }).click();

			await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
			expect(mocks.toast).toHaveBeenCalledWith('Already subscribed to Site Feed');
			expect(mocks.invalidateAll).not.toHaveBeenCalled();
		});

		it('keeps the dialog open and shows a subscribe error', async () => {
			clipboardReturning('https://example.com/subscribe-error');
			const calls = installFetch({ body: BOTH_BODY }, 'ok', {
				status: 400,
				body: { message: 'That feed is not allowed.' }
			});

			await render(ClipboardPrompt);
			await page.getByRole('button', { name: 'Add feed' }).click();

			await expect.element(page.getByRole('alert')).toBeVisible();
			await expect.element(page.getByRole('alert')).toHaveTextContent('That feed is not allowed.');
			await expect.element(page.getByRole('dialog')).toBeVisible();
			await expect.element(page.getByRole('button', { name: 'Add feed' })).toBeEnabled();
			expect(saveCalls(calls)).toHaveLength(0);
			expect(mocks.toast).not.toHaveBeenCalled();
		});

		it('shows the fallback message when the subscribe request fails', async () => {
			clipboardReturning('https://example.com/network-error');
			installFetch({ body: BOTH_BODY }, 'ok', 'reject');

			await render(ClipboardPrompt);
			await page.getByRole('button', { name: 'Add feed' }).click();

			await expect.element(page.getByRole('alert')).toHaveTextContent('Could not add that feed.');
			await expect.element(page.getByRole('dialog')).toBeVisible();
		});

		it('still saves the page from the choice dialog', async () => {
			clipboardReturning('https://example.com/save-page');
			const calls = installFetch({ body: BOTH_BODY }, 'ok');

			await render(ClipboardPrompt);
			await page.getByRole('button', { name: 'Add to inbox' }).click();

			await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
			await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Saved to inbox'));
			expect(saveCalls(calls)).toHaveLength(1);
			expect(feedCalls(calls)).toHaveLength(0);
		});

		it('offers only the feed when the copied URL is itself a feed', async () => {
			clipboardReturning(FEED_URL);
			installFetch({
				body: { saved: false, feed: { url: FEED_URL, title: 'Example Feed' }, isFeed: true }
			});

			await render(ClipboardPrompt);

			await expect.element(page.getByText('Add feed?', { exact: true })).toBeVisible();
			await expect
				.element(page.getByText('You have a feed link copied. Subscribe to it?', { exact: true }))
				.toBeVisible();
			expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Add to inbox');
			await expect.element(page.getByRole('button', { name: 'Add feed' })).toHaveFocus();
		});

		it('stays silent for a feed URL that is already subscribed', async () => {
			clipboardReturning(KNOWN_FEED_URL);
			const calls = installFetch({
				body: { saved: false, feed: null, isFeed: true }
			});

			await render(ClipboardPrompt);
			await vi.waitFor(() => expect(lookupCalls(calls)).toHaveLength(1));
			await flush();

			expect(document.querySelector('[role="dialog"]')).toBeNull();
			expect(askedStore()).toContain(KNOWN_FEED_URL);
			expect(mocks.toast).not.toHaveBeenCalled();
		});

		it('disables both actions while the subscribe request is pending', async () => {
			clipboardReturning('https://example.com/pending');
			installFetch({ body: BOTH_BODY }, 'ok', 'pending');

			await render(ClipboardPrompt);
			await page.getByRole('button', { name: 'Add feed' }).click();

			await expect.element(page.getByRole('button', { name: 'Adding…' })).toBeDisabled();
			await expect.element(page.getByRole('button', { name: 'Add to inbox' })).toBeDisabled();

			releaseFeed?.();
			await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Subscribed to Site Feed'));
		});
	});
});
