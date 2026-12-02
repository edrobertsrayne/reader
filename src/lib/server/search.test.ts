import { beforeEach, describe, expect, it } from 'vitest';

beforeEach(() => {
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
});

describe('searchItems', () => {
	it('shows the hostname when a URL-only hit has no title', () => {
		const at = now();
		db.insert(item)
			.values({
				id: 'untitled',
				userId: 'user-1',
				url: 'https://www.example.com/untitled',
				normalizedUrl: 'https://www.example.com/untitled',
				enteredInboxAt: at,
				createdAt: at,
				updatedAt: at
			})
			.run();

		const page = searchItems('user-1', 'untitled');

		expect(page.hits).toHaveLength(1);
		expect(page.hits[0].titleHtml).toBe('example.com');
	});
});
