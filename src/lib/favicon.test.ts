import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

function read(path: string): string {
	return readFileSync(join(src, path), 'utf8');
}

function attributes(tag: string): Record<string, string> {
	const found: Record<string, string> = {};
	for (const match of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) found[match[1]] = match[2];
	return found;
}

function firstTag(source: string, name: 'svg' | 'circle' | 'path'): Record<string, string> {
	const tag = source.match(new RegExp(`<${name}\\b[^>]*>`))?.[0];
	if (!tag) throw new Error(`expected a <${name}> element`);
	return attributes(tag);
}

// Reads the accent from layout.css so the static favicon cannot drift from the
// palette it copies.
function accentIn(css: string, selector: string): string {
	const block = css.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`))?.[1];
	const accent = block?.match(/--accent:\s*(#[0-9a-f]{3,8})/i)?.[1];
	if (!accent) throw new Error(`no --accent colour in ${selector}`);
	return accent.toLowerCase();
}

const favicon = () => read('lib/assets/favicon.svg');
const logo = () => read('lib/components/Logo.svelte');
const layoutCss = () => read('routes/layout.css');

describe('favicon', () => {
	it('is not the SvelteKit default', () => {
		expect(favicon()).not.toMatch(/svelte-logo|#ff3e00|M94\.157/i);
	});

	it('uses the Logo mark geometry', () => {
		const svg = favicon();
		const mark = logo();

		expect(firstTag(svg, 'svg').viewBox).toBe('0 0 20 20');

		const circle = firstTag(svg, 'circle');
		const logoCircle = firstTag(mark, 'circle');
		expect(circle.cx).toBe(logoCircle.cx);
		expect(circle.cy).toBe(logoCircle.cy);
		expect(circle.r).toBe(logoCircle.r);
		expect(circle.fill).toBe('none');
		const strokeWidth = Number(circle['stroke-width']);
		expect(strokeWidth).toBeGreaterThanOrEqual(1.5);
		expect(strokeWidth).toBeLessThanOrEqual(2);

		const logoPath = firstTag(mark, 'path');
		expect(firstTag(svg, 'path').d).toBe(logoPath.d);
		expect(logoPath.d).toBe('M10 1.75a8.25 8.25 0 0 0 0 16.5z');
	});

	it('uses the accent colour from layout.css in light and dark', () => {
		const svg = favicon();
		const light = accentIn(layoutCss(), ':root');
		const dark = accentIn(layoutCss(), '\\.dark');

		const mediaIndex = svg.search(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/);
		expect(mediaIndex).toBeGreaterThanOrEqual(0);
		expect(svg.slice(0, mediaIndex).toLowerCase()).toContain(light);
		expect(svg.slice(mediaIndex).toLowerCase()).toContain(dark);

		const hexes = [...svg.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((match) => match[0].toLowerCase());
		expect([...new Set(hexes)].sort()).toEqual([light, dark].sort());
	});

	it('is still linked from the root layout', () => {
		const layout = read('routes/+layout.svelte');
		expect(layout).toContain("import favicon from '#lib/assets/favicon.svg'");
		expect(layout).toMatch(/<link rel="icon"[^>]*type="image\/svg\+xml"[^>]*href=\{favicon\}/);
		expect(read('app.html')).not.toMatch(/rel="icon"/);
	});
});
