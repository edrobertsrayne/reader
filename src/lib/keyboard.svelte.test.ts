import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerShortcut } from './keyboard.ts';

let dialog: HTMLElement | null = null;

function openAlertDialog(): void {
	dialog = document.createElement('div');
	dialog.setAttribute('role', 'alertdialog');
	dialog.setAttribute('data-state', 'open');
	document.body.append(dialog);
}

function press(key: string): KeyboardEvent {
	const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
	window.dispatchEvent(event);
	return event;
}

afterEach(() => {
	dialog?.remove();
	dialog = null;
});

describe('keyboard alert dialog guard', () => {
	it('does not run a single-key shortcut while an alert dialog is open', () => {
		const spy = vi.fn();
		const unregister = registerShortcut('e', spy);

		press('e');
		expect(spy).toHaveBeenCalledTimes(1);

		openAlertDialog();
		press('e');
		expect(spy).toHaveBeenCalledTimes(1);

		dialog?.remove();
		dialog = null;
		press('e');
		expect(spy).toHaveBeenCalledTimes(2);

		unregister();
	});

	it('leaves Escape to the open dialog so Bits can close it', () => {
		const spy = vi.fn();
		const unregister = registerShortcut('Escape', spy);

		openAlertDialog();
		const event = press('Escape');

		expect(spy).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);

		unregister();
	});

	it('does not leak the closing Escape to the page shortcut behind the dialog', () => {
		const spy = vi.fn();
		const unregister = registerShortcut('Escape', spy);
		openAlertDialog();

		// Bits closes the dialog from a document keydown listener; the shortcut must not fire
		// once that same event reaches the page.
		const closeDialog = () => {
			dialog?.remove();
			dialog = null;
		};
		document.addEventListener('keydown', closeDialog);
		document.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		document.removeEventListener('keydown', closeDialog);

		expect(spy).not.toHaveBeenCalled();
		unregister();
	});
});
