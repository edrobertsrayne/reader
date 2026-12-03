import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { registerShortcut } from '#lib/keyboard.ts';
import type { SaveResult } from '#lib/save-client.ts';
import SaveDialog from './SaveDialog.svelte';

const mocks = vi.hoisted(() => ({ invalidateAll: vi.fn(), saveUrl: vi.fn() }));

vi.mock('$app/navigation', () => ({ invalidateAll: mocks.invalidateAll }));
vi.mock('#lib/save-client.ts', () => ({ saveUrl: mocks.saveUrl }));

const URL_VALUE = 'https://example.com/article';
const SAVED: SaveResult = { ok: true, itemId: 'item-1' };

let onSaved: () => void;
let unregister: Array<() => void> = [];
let resolveSave: ((result: SaveResult) => void) | null = null;

function dialog() {
	return page.getByRole('dialog');
}

async function openDialog() {
	return render(SaveDialog, { open: true, onSaved });
}

async function typeUrl(value = URL_VALUE) {
	await page.getByLabelText('URL').fill(value);
}

async function enterOnContent() {
	const content = dialog().element() as HTMLElement;
	content.focus();
	await userEvent.keyboard('{Enter}');
}

/** Focus without activating, so a button can be targeted with Enter. */
function focusElement(element: HTMLElement): Promise<void> {
	element.focus();
	return Promise.resolve();
}

function focusCancel(): Promise<void> {
	return focusElement(page.getByRole('button', { name: 'Cancel' }).element() as HTMLElement);
}

function focusSave(): Promise<void> {
	return focusElement(page.getByRole('button', { name: 'Save article' }).element() as HTMLElement);
}

function focusContent(): Promise<void> {
	return focusElement(dialog().element() as HTMLElement);
}

beforeEach(() => {
	mocks.invalidateAll.mockReset();
	mocks.saveUrl.mockReset();
	mocks.saveUrl.mockResolvedValue(SAVED);
	onSaved = vi.fn();
	unregister = [];
	resolveSave = null;
});

afterEach(() => {
	for (const stop of unregister) stop();
	unregister = [];
});

describe('SaveDialog keyboard', () => {
	it('saves once when Enter is pressed in the URL input', async () => {
		await openDialog();

		await typeUrl();
		await page.getByLabelText('URL').click();
		await userEvent.keyboard('{Enter}');

		await vi.waitFor(() => expect(mocks.saveUrl).toHaveBeenCalledTimes(1));
		expect(mocks.saveUrl).toHaveBeenCalledWith(URL_VALUE);
		await expect.element(dialog()).not.toBeInTheDocument();
		expect(mocks.invalidateAll).toHaveBeenCalled();
		expect(onSaved).toHaveBeenCalled();
	});

	it('does not save an empty or whitespace-only URL', async () => {
		await openDialog();

		await page.getByLabelText('URL').click();
		await userEvent.keyboard('{Enter}');
		await enterOnContent();

		await typeUrl('   ');
		await page.getByLabelText('URL').click();
		await userEvent.keyboard('{Enter}');
		await enterOnContent();

		expect(mocks.saveUrl).not.toHaveBeenCalled();
		await expect.element(dialog()).toBeVisible();
	});

	it('does not submit again while a save is pending', async () => {
		mocks.saveUrl.mockImplementation(
			() =>
				new Promise<SaveResult>((resolve) => {
					resolveSave = resolve;
				})
		);
		await openDialog();

		await typeUrl();
		await page.getByLabelText('URL').click();
		await userEvent.keyboard('{Enter}');
		await vi.waitFor(() => expect(mocks.saveUrl).toHaveBeenCalledTimes(1));

		await page.getByLabelText('URL').click();
		await userEvent.keyboard('{Enter}');
		await enterOnContent();

		expect(mocks.saveUrl).toHaveBeenCalledTimes(1);

		resolveSave?.(SAVED);
		await expect.element(dialog()).not.toBeInTheDocument();
		expect(mocks.saveUrl).toHaveBeenCalledTimes(1);
	});

	it('saves once when Enter is pressed on the dialog content', async () => {
		await openDialog();

		await typeUrl();
		await enterOnContent();

		await vi.waitFor(() => expect(mocks.saveUrl).toHaveBeenCalledTimes(1));
		expect(mocks.saveUrl).toHaveBeenCalledWith(URL_VALUE);
		await expect.element(dialog()).not.toBeInTheDocument();
	});

	it('saves once when Enter is pressed on the focused Save article button', async () => {
		await openDialog();

		await typeUrl();
		await focusSave();
		await userEvent.keyboard('{Enter}');

		await vi.waitFor(() => expect(mocks.saveUrl).toHaveBeenCalledTimes(1));
		await expect.element(dialog()).not.toBeInTheDocument();
	});

	it('cancels when Enter is pressed on the focused Cancel button', async () => {
		await openDialog();

		await typeUrl();
		await focusCancel();
		await userEvent.keyboard('{Enter}');

		await expect.element(dialog()).not.toBeInTheDocument();
		expect(mocks.saveUrl).not.toHaveBeenCalled();
	});

	it('cancels without saving when Cancel is clicked', async () => {
		await openDialog();

		await typeUrl();
		await page.getByRole('button', { name: 'Cancel' }).click();

		await expect.element(dialog()).not.toBeInTheDocument();
		expect(mocks.saveUrl).not.toHaveBeenCalled();
	});

	it.each([
		['the URL input', async () => page.getByLabelText('URL').click()],
		['the Cancel button', focusCancel],
		['the Save article button', focusSave],
		['the dialog content', focusContent]
	])('closes on Escape from %s and resets on reopen', async (_label, focus) => {
		const rendered = await openDialog();

		await typeUrl();
		await focus();
		await userEvent.keyboard('{Escape}');

		await expect.element(dialog()).not.toBeInTheDocument();
		expect(mocks.saveUrl).not.toHaveBeenCalled();

		await rendered.rerender({ open: true, onSaved });
		await expect.element(dialog()).toBeVisible();
		const input = page.getByLabelText('URL').element() as HTMLInputElement;
		expect(input.value).toBe('');
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});

	it('does not submit while an IME composition is active', async () => {
		await openDialog();

		await typeUrl();
		const input = page.getByLabelText('URL').element();
		const event = new KeyboardEvent('keydown', {
			key: 'Enter',
			isComposing: true,
			bubbles: true,
			cancelable: true
		});
		input.dispatchEvent(event);

		expect(mocks.saveUrl).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it('lets page shortcuts through again once the dialog has closed', async () => {
		const enter = vi.fn();
		unregister.push(registerShortcut('Enter', enter));

		await openDialog();
		await typeUrl();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect.element(dialog()).not.toBeInTheDocument();

		await userEvent.keyboard('{Enter}');

		expect(enter).toHaveBeenCalledTimes(1);
	});

	it.each([
		['the URL input', async () => page.getByLabelText('URL').click()],
		['the Cancel button', focusCancel],
		['the Save article button', focusSave],
		['the dialog content', focusContent]
	])('never runs a registered global Enter shortcut from %s', async (_label, focus) => {
		const enter = vi.fn();
		unregister.push(registerShortcut('Enter', enter));

		await openDialog();
		await typeUrl();
		await focus();
		await userEvent.keyboard('{Enter}');

		expect(enter).not.toHaveBeenCalled();
	});

	it.each([
		['the URL input', async () => page.getByLabelText('URL').click()],
		['the Cancel button', focusCancel],
		['the Save article button', focusSave],
		['the dialog content', focusContent]
	])('never runs a registered global Escape shortcut from %s', async (_label, focus) => {
		const escape = vi.fn();
		unregister.push(registerShortcut('Escape', escape));

		await openDialog();
		await typeUrl();
		await focus();
		await userEvent.keyboard('{Escape}');

		expect(escape).not.toHaveBeenCalled();
	});
});
