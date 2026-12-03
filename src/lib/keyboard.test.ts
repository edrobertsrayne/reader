// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerShortcut } from './keyboard.ts';

const cleanups: Array<() => void> = [];
let platformDescriptor: PropertyDescriptor | undefined;

function setPlatform(platform: string) {
	if (!platformDescriptor) {
		platformDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
	}
	Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
}

function press(init: KeyboardEventInit, target: EventTarget = window): KeyboardEvent {
	const event = new KeyboardEvent('keydown', {
		bubbles: true,
		cancelable: true,
		...init
	});
	target.dispatchEvent(event);
	return event;
}

function on(key: string, handler: () => void) {
	cleanups.push(registerShortcut(key, handler));
}

afterEach(() => {
	for (const off of cleanups.splice(0)) off();
	document.body.innerHTML = '';
	if (platformDescriptor) Object.defineProperty(navigator, 'platform', platformDescriptor);
	vi.restoreAllMocks();
});

describe('mod+ shortcuts', () => {
	it('fires on Ctrl+/ and prevents the browser default', () => {
		setPlatform('Linux x86_64');
		const handler = vi.fn();
		on('mod+/', handler);

		const event = press({ key: '/', ctrlKey: true });

		expect(handler).toHaveBeenCalledTimes(1);
		expect(event.defaultPrevented).toBe(true);
	});

	it('uses Cmd on Apple platforms and ignores Ctrl there', () => {
		setPlatform('MacIntel');
		const handler = vi.fn();
		on('mod+/', handler);

		const meta = press({ key: '/', metaKey: true });
		expect(handler).toHaveBeenCalledTimes(1);
		expect(meta.defaultPrevented).toBe(true);

		const ctrl = press({ key: '/', ctrlKey: true });
		expect(handler).toHaveBeenCalledTimes(1);
		expect(ctrl.defaultPrevented).toBe(false);
	});

	it('matches a non-letter key while Shift is held, for Shift-for-slash layouts', () => {
		setPlatform('Linux x86_64');
		const handler = vi.fn();
		on('mod+/', handler);

		const event = press({ key: '/', ctrlKey: true, shiftKey: true });

		expect(handler).toHaveBeenCalledTimes(1);
		expect(event.defaultPrevented).toBe(true);
	});

	it('still rejects Shift for letter keys', () => {
		setPlatform('Linux x86_64');
		const handler = vi.fn();
		on('mod+k', handler);

		press({ key: 'k', ctrlKey: true });
		expect(handler).toHaveBeenCalledTimes(1);

		press({ key: 'K', ctrlKey: true, shiftKey: true });
		expect(handler).toHaveBeenCalledTimes(1);
	});

	it('ignores Alt and auto-repeat', () => {
		setPlatform('Linux x86_64');
		const handler = vi.fn();
		on('mod+/', handler);

		press({ key: '/', ctrlKey: true, altKey: true });
		press({ key: '/', ctrlKey: true, repeat: true });

		expect(handler).not.toHaveBeenCalled();
	});

	it('works from a text field, where a bare key is still ignored', () => {
		setPlatform('Linux x86_64');
		const modHandler = vi.fn();
		const plainHandler = vi.fn();
		on('mod+/', modHandler);
		on('/', plainHandler);

		const input = document.createElement('input');
		document.body.append(input);

		press({ key: '/', ctrlKey: true }, input);
		expect(modHandler).toHaveBeenCalledTimes(1);

		press({ key: '/' }, input);
		expect(plainHandler).not.toHaveBeenCalled();
	});
});

describe('plain / shortcut', () => {
	it('does not fire when Ctrl is held', () => {
		setPlatform('Linux x86_64');
		const plainHandler = vi.fn();
		const modHandler = vi.fn();
		on('/', plainHandler);
		on('mod+/', modHandler);

		press({ key: '/', ctrlKey: true });
		expect(modHandler).toHaveBeenCalledTimes(1);
		expect(plainHandler).not.toHaveBeenCalled();

		press({ key: '/' });
		expect(plainHandler).toHaveBeenCalledTimes(1);
	});
});
