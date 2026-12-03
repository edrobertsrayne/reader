import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ShortcutsHelp from './ShortcutsHelp.svelte';

function rowKeys(label: string): string[] {
	const term = [...document.querySelectorAll('dt')].find((dt) => dt.textContent?.trim() === label);
	if (!term) throw new Error(`No shortcut row for "${label}"`);

	return [...term.parentElement!.querySelectorAll('kbd')].map(
		(kbd) => kbd.textContent?.trim() ?? ''
	);
}

describe('ShortcutsHelp', () => {
	it('shows the command palette as ctrl+/ and cmd+/', async () => {
		await render(ShortcutsHelp, { open: true });

		expect(rowKeys('Command palette')).toEqual(['ctrl+/', 'cmd+/']);
	});

	it('keeps plain / as the search shortcut and drops ctrl+k', async () => {
		await render(ShortcutsHelp, { open: true });

		expect(rowKeys('Search everything')).toEqual(['/']);
		expect(document.body.textContent).not.toContain('ctrl+k');
	});
});
