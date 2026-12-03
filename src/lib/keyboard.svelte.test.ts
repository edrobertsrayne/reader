import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerShortcut } from './keyboard.ts';

let unregister: Array<() => void> = [];
let modal: HTMLElement | null = null;

function register(key: string) {
	const handler = vi.fn();
	unregister.push(registerShortcut(key, handler));
	return handler;
}

function press(key: string, init: KeyboardEventInit = {}) {
	const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
	document.body.dispatchEvent(event);
	return event;
}

function openModal() {
	modal = document.createElement('div');
	modal.setAttribute('aria-modal', 'true');
	document.body.append(modal);
}

beforeEach(() => {
	unregister = [];
	modal = null;
});

afterEach(() => {
	for (const stop of unregister) stop();
	unregister = [];
	modal?.remove();
	modal = null;
});

describe('keyboard.ts', () => {
	it('runs plain shortcuts when no dialog is open', () => {
		const enter = register('Enter');
		const escape = register('Escape');
		const j = register('j');

		press('Enter');
		press('Escape');
		press('j');

		expect(enter).toHaveBeenCalledTimes(1);
		expect(escape).toHaveBeenCalledTimes(1);
		expect(j).toHaveBeenCalledTimes(1);
	});

	it('runs a two-key sequence when no dialog is open', () => {
		const gotoInbox = register('g i');

		press('g');
		press('i');

		expect(gotoInbox).toHaveBeenCalledTimes(1);
	});

	it('skips plain and sequence shortcuts while a modal dialog is open', () => {
		openModal();

		const enter = register('Enter');
		const escape = register('Escape');
		const j = register('j');
		const gotoInbox = register('g i');

		const event = press('Enter');
		press('Escape');
		press('j');
		press('g');
		press('i');

		expect(enter).not.toHaveBeenCalled();
		expect(escape).not.toHaveBeenCalled();
		expect(j).not.toHaveBeenCalled();
		expect(gotoInbox).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it('still runs mod+k while a modal dialog is open', () => {
		openModal();
		const palette = register('mod+k');
		const apple = /mac|iphone|ipad/i.test(navigator.platform);

		press('k', apple ? { metaKey: true } : { ctrlKey: true });

		expect(palette).toHaveBeenCalledTimes(1);
	});
});
