import { describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../routes/layout.css';
import DeleteItemDialog from './DeleteItemDialog.svelte';

function dialog(): Element | null {
	return document.querySelector('[role="alertdialog"]');
}

async function openDialog(onconfirm: () => Promise<boolean> = vi.fn(() => Promise.resolve(true))) {
	const result = await render(DeleteItemDialog, { open: true, title: 'An article', onconfirm });
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	return { ...result, onconfirm };
}

describe('DeleteItemDialog', () => {
	it('puts focus on Cancel when it opens', async () => {
		await openDialog();

		await vi.waitFor(() => {
			expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
		});
	});

	it('cancels without calling onconfirm', async () => {
		const { onconfirm } = await openDialog();

		await page.getByRole('button', { name: 'Cancel' }).click();

		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(onconfirm).not.toHaveBeenCalled();
	});

	it('Escape closes without calling onconfirm', async () => {
		const { onconfirm } = await openDialog();

		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(onconfirm).not.toHaveBeenCalled();
	});

	it('an overlay click closes without calling onconfirm', async () => {
		const { onconfirm } = await openDialog();

		await page.getByTestId('delete-overlay').click({ position: { x: 5, y: 5 } });

		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(onconfirm).not.toHaveBeenCalled();
	});

	it('confirms once and closes when onconfirm resolves true', async () => {
		const { onconfirm } = await openDialog();

		await page.getByTestId('delete-confirm').click();

		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(onconfirm).toHaveBeenCalledTimes(1);
	});

	it('stays open with a danger alert when onconfirm resolves false', async () => {
		const onconfirm = vi.fn(() => Promise.resolve(false));
		await openDialog(onconfirm);

		await page.getByTestId('delete-confirm').click();

		await vi.waitFor(() => expect(dialog()).not.toBeNull());
		expect(onconfirm).toHaveBeenCalledTimes(1);
		expect(document.body.textContent).toContain('Couldn’t delete this item. Try again.');
		await expect.element(page.getByTestId('delete-confirm')).toHaveTextContent('Delete');
	});
});
