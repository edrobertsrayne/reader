import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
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

// The old lowercase app name in the places users can see it: tab titles, the
// wordmark spans and the bookmarklet link. Split so this guard does not match
// the pattern it forbids.
const OLD_APP_NAME = ['rea', 'der'].join('');
const STALE_APP_NAME = new RegExp(
	[
		`·\\s*${OLD_APP_NAME}\\b`,
		`>${OLD_APP_NAME}<`,
		`Save to ${OLD_APP_NAME}`,
		`'${OLD_APP_NAME}'\\)`
	].join('|')
);

describe('app name in the source', () => {
	it('has no user-visible lowercase "reader" app name left', () => {
		const offenders = filesUnder(src, '.svelte')
			.filter((path) => STALE_APP_NAME.test(readFileSync(path, 'utf8')))
			.map((path) => relative(src, path));

		expect(offenders).toEqual([]);
	});

	it.each([
		'lib/components/SidebarContent.svelte',
		'routes/(reader)/item/[id]/+page.svelte',
		'routes/(app)/+layout.svelte',
		'routes/(app)/bookmarklet/+page.svelte',
		'routes/(app)/search/+page.svelte',
		'routes/(app)/settings/+page.svelte',
		'routes/login/+page.svelte',
		'routes/save/+page.svelte'
	])('%s takes the app name from APP_NAME', (path) => {
		expect(readFileSync(join(src, path), 'utf8')).toContain('APP_NAME');
	});
});
