import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

function filesUnder(dir: string, suffix: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...filesUnder(path, suffix));
		else if (entry.name.endsWith(suffix)) found.push(path);
	}
	return found;
}

// Everything a user can read: Svelte templates, and the copy modules under
// src/lib. Tests and server internals are not user-facing copy.
const userFacing = [...filesUnder(src, '.svelte'), ...filesUnder(join(src, 'lib'), '.ts')].filter(
	(path) =>
		!path.endsWith('.test.ts') &&
		!path.endsWith('.spec.ts') &&
		!path.includes(`${sep}lib${sep}server${sep}`)
);

// "Mark read", "Mark unread", "Mark as read" and friends, in any casing too.
// Built from pieces so this file does not match the patterns it forbids.
const BANNED = [
	new RegExp(`\\b${['mark', '(ed)? (as )?(un)?read'].join('')}\\b`, 'i'),
	new RegExp(`\\b${['mark', '(ed)? as done'].join('')}\\b`, 'i')
];

describe('triage terminology in the UI source', () => {
	it('never names a Done action "read" or a Done action "as done"', () => {
		const offenders = userFacing.flatMap((path) => {
			const lines = readFileSync(path, 'utf8').split('\n');
			return lines.flatMap((line, index) =>
				BANNED.some((pattern) => pattern.test(line))
					? [`${relative(src, path)}:${index + 1} ${line.trim()}`]
					: []
			);
		});

		expect(offenders).toEqual([]);
	});

	it('shows the bold-title indicator as New / Seen in the reader', () => {
		const reader = readFileSync(join(src, 'routes/(reader)/item/[id]/+page.svelte'), 'utf8');

		expect(reader).not.toMatch(/['"](Read|Unread)['"]/);
	});

	it.each(['lib/components/ShortcutsHelp.svelte', 'routes/(reader)/item/[id]/+page.svelte'])(
		'%s takes the New / Seen copy from terminology.ts',
		(path) => {
			expect(readFileSync(join(src, path), 'utf8')).toContain("from '#lib/terminology.ts'");
		}
	);
});
