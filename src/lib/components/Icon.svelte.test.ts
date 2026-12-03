import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Icon from './Icon.svelte';

/** Every public Icon name and the Lucide kebab class it must render. */
const iconNames: [string, string][] = [
	['inbox', 'inbox'],
	['panel-left', 'panel-left'],
	['panel-right', 'panel-right'],
	['plus', 'plus'],
	['sign-out', 'log-out'],
	['external', 'external-link'],
	['arrow-right', 'arrow-right'],
	['bookmark', 'bookmark'],
	['wand', 'wand-sparkles'],
	['info', 'info'],
	['list', 'list'],
	['back', 'arrow-left'],
	['check', 'check'],
	['clock', 'clock'],
	['pin', 'pin'],
	['menu', 'menu'],
	['settings', 'sliders-horizontal'],
	['close', 'x'],
	['select', 'square-check'],
	['calendar', 'calendar'],
	['theme', 'contrast'],
	['search', 'search'],
	['mail', 'mail'],
	['chevron-left', 'chevron-left'],
	['chevron-right', 'chevron-right'],
	['trash', 'trash-2']
];

describe('Icon', () => {
	it.each(iconNames)('renders %s as lucide-%s', async (name, kebab) => {
		const { container } = await render(Icon, { name });
		const svg = container.querySelector('svg');

		expect(svg).not.toBeNull();
		expect(svg!.classList.contains('lucide')).toBe(true);
		expect(svg!.classList.contains(`lucide-${kebab}`)).toBe(true);
	});

	it('defaults to 16px', async () => {
		const { container } = await render(Icon, { name: 'inbox' });
		const svg = container.querySelector('svg')!;

		expect(svg.getAttribute('width')).toBe('16');
		expect(svg.getAttribute('height')).toBe('16');
	});

	it('renders at the requested size', async () => {
		const { container } = await render(Icon, { name: 'pin', size: 14 });
		const svg = container.querySelector('svg')!;

		expect(svg.getAttribute('width')).toBe('14');
		expect(svg.getAttribute('height')).toBe('14');
	});

	it('keeps the stroke, fill and aria contract', async () => {
		const { container } = await render(Icon, { name: 'inbox' });
		const svg = container.querySelector('svg')!;

		expect(svg.getAttribute('aria-hidden')).toBe('true');
		expect(svg.getAttribute('stroke')).toBe('currentColor');
		expect(svg.getAttribute('stroke-width')).toBe('1.75');
		expect(svg.getAttribute('fill')).toBe('none');
		expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
	});

	it('forwards the class prop alongside the lucide classes', async () => {
		const { container } = await render(Icon, { name: 'pin', class: 'shrink-0 text-accent' });
		const svg = container.querySelector('svg')!;

		expect(svg.classList.contains('lucide')).toBe(true);
		expect(svg.classList.contains('lucide-pin')).toBe(true);
		expect(svg.classList.contains('shrink-0')).toBe(true);
		expect(svg.classList.contains('text-accent')).toBe(true);
	});

	it('renders nothing for an unknown name', async () => {
		const { container } = await render(Icon, { name: 'nope' });

		expect(container.querySelector('svg')).toBeNull();
	});

	it('renders at least one shape element', async () => {
		const { container } = await render(Icon, { name: 'inbox' });
		const svg = container.querySelector('svg')!;

		expect(svg.querySelector('path, circle, rect, line, polyline')).not.toBeNull();
	});
});
