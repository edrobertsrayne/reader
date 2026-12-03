import { describe, expect, it } from 'vitest';
import { APP_NAME } from '#lib/app-name.ts';

describe('APP_NAME', () => {
	it('is the capitalised app name shown to users', () => {
		expect(APP_NAME).toBe('Reader');
	});
});
