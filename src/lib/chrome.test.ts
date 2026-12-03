import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIDEBAR_ITEM_ACTIVE_CLASS, SIDEBAR_ITEM_CLASS, SIDEBAR_ITEM_IDLE_CLASS } from '#lib/ui.ts';

function read(path: string): string {
	return readFileSync(`${process.cwd()}/${path}`, 'utf8');
}

/** Every `.svelte` file below `dir`, as repo-relative paths. */
function svelteFiles(dir: string): string[] {
	return readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((entry) => {
		const path = `${dir}/${entry.name}`;
		if (entry.isDirectory()) return svelteFiles(path);
		return entry.name.endsWith('.svelte') ? [path] : [];
	});
}

/** The body of the rule whose selector starts a line with `selector`. */
function block(source: string, selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const match = new RegExp(`^[\\t ]*${escaped}\\s*\\{`, 'm').exec(source);
	if (!match) throw new Error(`No block for ${selector}`);

	const open = match.index + match[0].length - 1;
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		if (source[index] === '{') depth += 1;
		if (source[index] === '}') {
			depth -= 1;
			if (depth === 0) return source.slice(open + 1, index);
		}
	}
	throw new Error(`Unclosed block for ${selector}`);
}

/** The first `<tag …>` that contains `needle`, so class order does not matter. */
function tag(source: string, name: string, needle: string): string {
	for (const match of source.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))) {
		if (match[0].includes(needle)) return match[0];
	}
	throw new Error(`No <${name}> containing ${needle}`);
}

/** Custom property declarations of a block, with runs of whitespace collapsed. */
function tokens(source: string): Map<string, string> {
	const found = new Map<string, string>();
	for (const match of source.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
		found.set(match[1], match[2].replace(/\s+/g, ' ').trim());
	}
	return found;
}

const css = read('src/routes/layout.css');
const light = tokens(block(css, ':root'));
const dark = tokens(block(css, '.dark'));
const theme = block(css, '@theme inline');
const html = block(block(css, '@layer base'), 'html');
const sectionLabel = block(css, '@utility section-label');
const ui = read('src/lib/ui.ts');
const sidebar = read('src/lib/components/SidebarContent.svelte');
const layout = read('src/routes/(app)/+layout.svelte');
const itemPage = read('src/routes/(reader)/item/[id]/+page.svelte');

describe('Linear-style chrome tokens', () => {
	it('defines the active fill and subtle border in both themes', () => {
		for (const [name, themeTokens] of [
			['light', light],
			['dark', dark]
		] as const) {
			expect(themeTokens.has('active'), `${name} --active`).toBe(true);
			expect(themeTokens.has('border-subtle'), `${name} --border-subtle`).toBe(true);
		}
	});

	it('uses the layered dark surfaces, luminous text tiers and translucent borders', () => {
		const expected: Record<string, string> = {
			bg: '#0f1011',
			side: '#08090a',
			text: '#f7f8f8',
			body: '#d0d6e0',
			muted: '#8a8f98',
			faint: '#62666d',
			border: 'rgb(255 255 255 / 0.08)',
			'border-subtle': 'rgb(255 255 255 / 0.05)',
			hover: 'rgb(255 255 255 / 0.04)',
			active: 'rgb(255 255 255 / 0.07)',
			kbd: '#191a1b'
		};

		for (const [name, value] of Object.entries(expected)) {
			expect(dark.get(name), `--${name}`).toBe(value);
		}
	});

	it('uses cool light neutrals with translucent hover and active fills', () => {
		const expected: Record<string, string> = {
			side: '#f7f8f8',
			border: '#e6e6e6',
			'border-subtle': '#eeeff1',
			hover: 'rgb(0 0 0 / 0.04)',
			active: 'rgb(0 0 0 / 0.06)',
			muted: '#6b6f76',
			faint: '#9ca0a8'
		};

		for (const [name, value] of Object.entries(expected)) {
			expect(light.get(name), `--${name}`).toBe(value);
		}
	});

	it('exposes the new tokens to Tailwind', () => {
		expect(theme).toMatch(/--color-active:\s*var\(--active\);/);
		expect(theme).toMatch(/--color-border-subtle:\s*var\(--border-subtle\);/);
		expect(theme).toMatch(/--spacing-header:\s*44px;/);
	});

	it('names the tall surfaces instead of hard-coding their heights', () => {
		expect(theme).toMatch(/--spacing-sheet:\s*[\d.]+dvh;/);
		expect(theme).toMatch(/--spacing-dialog-tall:\s*[\d.]+vh;/);
		expect(theme).toMatch(/--spacing-palette:\s*min\([^)]+\);/);
	});

	it('turns on the Inter cv01 and ss03 alternates', () => {
		const features = /font-feature-settings:\s*([^;]+);/.exec(html)?.[1] ?? '';

		expect(features).toMatch(/['"]cv01['"]/);
		expect(features).toMatch(/['"]ss03['"]/);
	});

	it('renders group headings in sentence case at medium weight', () => {
		expect(sectionLabel).not.toContain('uppercase');
		expect(sectionLabel).not.toContain('letter-spacing');
		expect(sectionLabel).toMatch(/font-weight:\s*500;/);
		expect(sectionLabel).toContain('var(--muted)');
	});
});

describe('Linear-style sidebar rows', () => {
	it('exports neutral row constants as the class constants', () => {
		expect(SIDEBAR_ITEM_CLASS).toContain('h-8');
		expect(SIDEBAR_ITEM_CLASS).toContain('text-base');
		expect(SIDEBAR_ITEM_ACTIVE_CLASS).toContain('bg-active');
		expect(SIDEBAR_ITEM_ACTIVE_CLASS).toContain('text-text');
		expect(SIDEBAR_ITEM_ACTIVE_CLASS).not.toContain('accent');
		expect(SIDEBAR_ITEM_IDLE_CLASS).toContain('text-muted');
		expect(SIDEBAR_ITEM_IDLE_CLASS).toContain('hover:bg-hover');
	});

	it('builds every sidebar row from those constants', () => {
		const imported = /import \{([^}]+)\} from '#lib\/ui\.ts'/.exec(sidebar)?.[1] ?? '';

		for (const name of [
			'SIDEBAR_ITEM_CLASS',
			'SIDEBAR_ITEM_ACTIVE_CLASS',
			'SIDEBAR_ITEM_IDLE_CLASS'
		]) {
			expect(imported, `imports ${name}`).toContain(name);
			expect(sidebar, `uses ${name}`).toContain(name);
		}
		expect(sidebar).not.toContain('text-accent');
		expect(sidebar).not.toContain('h-[52px]');
	});
});

describe('Linear-style app shell', () => {
	it('insets the content panel inside a sidebar-coloured wrapper', () => {
		const shell = tag(layout, 'div', 'h-dvh');
		const aside = tag(layout, 'aside', 'md:flex');

		expect(shell).toContain('bg-side');
		expect(layout).toContain('h-header');
		expect(layout).toContain('border-border-subtle');
		expect(layout).toContain('md:rounded-lg');
		expect(layout).not.toContain('h-[52px]');
		expect(aside).not.toContain('border-r');
	});

	it('keeps shell markup on the design token scale', () => {
		for (const [name, source] of [
			['ui.ts', ui],
			['SidebarContent.svelte', sidebar],
			['(app)/+layout.svelte', layout]
		] as const) {
			expect(source, `${name} hard-codes a colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
			expect(source, `${name} hard-codes a type size`).not.toContain('text-[');
		}
		expect(itemPage).not.toContain('h-[52px]');
		expect(itemPage.match(/h-header/g)).toHaveLength(2);
	});
});

describe('Linear-style chrome across every surface', () => {
	const surfaces = ['src/lib/components', 'src/routes'].flatMap(svelteFiles);

	it('finds the user-visible surfaces to check', () => {
		expect(surfaces.length).toBeGreaterThan(20);
		expect(surfaces).toContain('src/lib/components/InboxRow.svelte');
		expect(surfaces).toContain('src/routes/(reader)/item/[id]/+page.svelte');
	});

	it('builds every surface from the tokens, never from raw values', () => {
		for (const path of surfaces) {
			const source = read(path);

			expect(source, `${path} hard-codes a colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
			expect(source, `${path} hard-codes a type size`).not.toMatch(/\btext-\[/);
			expect(source, `${path} hard-codes a height`).not.toMatch(/(?:^|[\s"'])(?:min-|max-)?h-\[/);
			expect(source, `${path} hard-codes a radius`).not.toMatch(/\brounded-\[/);
			expect(source, `${path} still uses uppercase labels`).not.toMatch(/\buppercase\b/);
			expect(source, `${path} still widens letter spacing`).not.toMatch(
				/\btracking-(?:wide|wider|widest)\b/
			);
		}
	});

	it('dresses every dialog with the shared surface constant', () => {
		const dialogs = [
			'SaveDialog.svelte',
			'AddFeedDialog.svelte',
			'ClipboardPrompt.svelte',
			'FeedMenu.svelte',
			'SnoozeMenu.svelte',
			'ShortcutsHelp.svelte',
			'CommandPalette.svelte',
			'(app)/settings/+page.svelte'
		];

		for (const name of dialogs) {
			const path = name.startsWith('(') ? `src/routes/${name}` : `src/lib/components/${name}`;
			const contents = [...read(path).matchAll(/<Dialog\.Content\b[^>]*>/g)].map(
				(match) => match[0]
			);

			expect(contents.length, `${name} has a dialog`).toBeGreaterThan(0);
			for (const content of contents) {
				expect(content, `${name} writes its own dialog surface`).not.toMatch(
					/rounded-lg border border-border bg-bg/
				);
				expect(content, `${name} uses the dialog constant`).toMatch(/DIALOG_(?:PANEL_)?CLASS/);
			}
		}
	});

	it('uses the sidebar row constants in the reader rail too', () => {
		const reader = read('src/routes/(reader)/item/[id]/+page.svelte');
		const back = tag(reader, 'a', 'Back to inbox');

		expect(back).toContain('SIDEBAR_ITEM_CLASS');
		expect(back).toContain('SIDEBAR_ITEM_IDLE_CLASS');
		expect(back).not.toContain('text-accent');
	});

	it('keeps small labels sentence case and medium weight', () => {
		expect(ui).not.toMatch(/\buppercase\b/);
		expect(ui).not.toMatch(/\btracking-(?:wide|wider|widest)\b/);
		expect(ui).toMatch(/BADGE_CLASS\s*=\s*'[^']*font-medium/);
	});
});
