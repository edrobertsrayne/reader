import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import {
	feed,
	inboundBlock,
	inboundMessage,
	item,
	itemContent,
	job,
	undo,
	user
} from '../db/schema.ts';
import { unsubscribeFeed } from '../feeds/store.ts';
import { enqueueJob, runDueJobs } from '../jobs/runner.ts';
import { undoLast } from '../undo.ts';
import { ensureInboundToken } from './address.ts';
import { expireInboundRaw, registerEmailJobs } from './ingest.ts';
import { MAX_MESSAGES_PER_DAY, receiveEmail, type ReceiveStatus } from './receive.ts';
import { unblockSenderOf } from './messages.ts';

// Favicons are fetched over the network; these tests never leave the process.
vi.mock('../feeds/favicon.ts', () => ({ fetchFavicon: () => Promise.resolve(null) }));

const SECRET = 'test-inbound-secret';

function fixture(name: string): Buffer {
	return readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
}

let token = '';

function deliver(
	raw: Buffer,
	overrides: Partial<Parameters<typeof receiveEmail>[0]> = {}
): Promise<ReceiveStatus> {
	return receiveEmail({
		secret: SECRET,
		authorization: `Bearer ${SECRET}`,
		contentType: 'message/rfc822',
		envelopeTo: `${token}@in.reader.example.com`,
		envelopeFrom: 'sender@example.org',
		readBody: () => Promise.resolve(raw),
		...overrides
	});
}

/** The newsletter fixture, re-addressed so each test can send "another issue". */
function issue(id: string, from = 'hello@dispatch.example.org'): Buffer {
	return Buffer.from(
		fixture('newsletter.eml')
			.toString('utf8')
			.replace('issue-42@mail.example.org', `${id}@mail.example.org`)
			.replace('hello@dispatch.example.org', from)
	);
}

beforeAll(() => registerEmailJobs());

beforeEach(() => {
	db.delete(job).run();
	db.delete(inboundMessage).run();
	db.delete(inboundBlock).run();
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(undo).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	token = ensureInboundToken('user-1');
});

describe('receiveEmail', () => {
	it('answers 404 when the feature is off, before looking at anything else', async () => {
		expect(await deliver(issue('a'), { secret: '' })).toBe(404);
	});

	it('rejects a wrong secret, including one of a different length', async () => {
		expect(await deliver(issue('a'), { authorization: 'Bearer nope' })).toBe(401);
		expect(await deliver(issue('a'), { authorization: `Bearer ${SECRET}x` })).toBe(401);
		expect(await deliver(issue('a'), { authorization: null })).toBe(401);
	});

	it('rejects other content types', async () => {
		expect(await deliver(issue('a'), { contentType: 'application/json' })).toBe(415);
	});

	it('answers 404 for an unknown token and accepts any case and +suffix', async () => {
		expect(
			await deliver(issue('a'), { envelopeTo: 'zzzzzzzzzzzzzzzz@in.reader.example.com' })
		).toBe(404);
		expect(
			await deliver(issue('b'), { envelopeTo: `${token.toUpperCase()}+news@in.reader.example.com` })
		).toBe(202);
	});

	it('stores a duplicate delivery once and queues one job', async () => {
		expect(await deliver(issue('dup'))).toBe(202);
		expect(await deliver(issue('dup'))).toBe(202);

		expect(db.select().from(inboundMessage).all()).toHaveLength(1);
		expect(db.select().from(job).all()).toHaveLength(1);
	});

	it('identifies a message without a Message-ID by its content, not its transit headers', async () => {
		const bare = fixture('plain.eml')
			.toString('utf8')
			.replace(/^Message-ID:.*\n/m, '');
		expect(await deliver(Buffer.from(bare))).toBe(202);
		expect(await deliver(Buffer.from(`Received: from elsewhere; again\n${bare}`))).toBe(202);

		expect(db.select().from(inboundMessage).all()).toHaveLength(1);
	});

	it('answers 429 once the daily limit is reached', async () => {
		const at = now();
		for (let i = 0; i < MAX_MESSAGES_PER_DAY; i++) {
			db.insert(inboundMessage)
				.values({
					id: `m-${i}`,
					userId: 'user-1',
					messageId: `bulk-${i}`,
					envelopeTo: 'x',
					status: 'ingested',
					receivedAt: at
				})
				.run();
		}
		expect(await deliver(issue('over'))).toBe(429);
	});
});

describe('ingest_email', () => {
	it('turns a newsletter into an inbox item under a sender feed', async () => {
		await deliver(issue('one'));
		await runDueJobs();

		const [row] = db.select().from(item).all();
		const [senderFeed] = db.select().from(feed).all();
		expect(senderFeed).toMatchObject({
			kind: 'email',
			url: 'email:list:weekly.dispatch.example.org',
			title: 'The Weekly Dispatch'
		});
		expect(row).toMatchObject({
			feedId: senderFeed.id,
			title: 'Issue 42: Boring infrastructure',
			author: 'The Weekly Dispatch',
			state: 'inbox',
			savedAt: null,
			extractStatus: 'ok',
			url: 'mid:one%40mail.example.org'
		});
		const [content] = db.select().from(itemContent).all();
		expect(content.text).toContain('Most outages come from novelty');
		expect(db.select().from(inboundMessage).get()).toMatchObject({
			status: 'ingested',
			itemId: row.id
		});
	});

	it('groups mail from one mailing list into one feed even when From changes', async () => {
		await deliver(issue('one'));
		await deliver(issue('two', 'editor@other.example.org'));
		await runDueJobs();

		expect(db.select().from(feed).all()).toHaveLength(1);
		expect(db.select().from(item).all()).toHaveLength(2);
	});

	it('makes one feed per From address when there is no List-Id', async () => {
		await deliver(fixture('plain.eml'));
		await runDueJobs();

		expect(db.select().from(feed).get()?.url).toBe('email:ada@letters.example.org');
		expect(db.select().from(itemContent).get()?.extractor).toBe('email-text@1');
	});

	it('records a message that cannot be used as failed, with a readable reason', async () => {
		await deliver(Buffer.from('Message-ID: <no-sender@x>\nSubject: hi\n\nbody'));
		await runDueJobs();

		expect(db.select().from(inboundMessage).get()).toMatchObject({
			status: 'failed',
			error: 'This message has no sender.'
		});
		expect(db.select().from(item).all()).toHaveLength(0);
	});

	it('drops mail from an unsubscribed sender, and undo lets it through again', async () => {
		await deliver(issue('one'));
		await runDueJobs();
		const senderFeed = db.select().from(feed).get()!;

		const result = unsubscribeFeed('user-1', senderFeed.id);
		expect(db.select().from(inboundBlock).all()).toHaveLength(1);

		await deliver(issue('two'));
		await runDueJobs();
		expect(
			db
				.select()
				.from(inboundMessage)
				.where(eq(inboundMessage.messageId, 'two@mail.example.org'))
				.get()?.status
		).toBe('blocked');
		expect(db.select().from(feed).all()).toHaveLength(0);

		const outcome = undoLast('user-1', result!.undoToken);
		expect(outcome.restored).toBeGreaterThan(0);
		// Mail has nothing to poll or re-fetch.
		expect(outcome.feedIds).toEqual([]);
		expect(outcome.reextract).toEqual([]);
		expect(db.select().from(inboundBlock).all()).toHaveLength(0);

		await deliver(issue('three'));
		await runDueJobs();
		expect(db.select().from(feed).all()).toHaveLength(1);
		expect(db.select({ id: item.id }).from(item).all().length).toBeGreaterThan(0);
	});

	it('drops stored raw bytes after 30 days but keeps the item', async () => {
		await deliver(issue('one'));
		await runDueJobs();

		expect(expireInboundRaw()).toBe(0);
		db.update(inboundMessage)
			.set({ receivedAt: new Date(now().getTime() - 31 * 24 * 60 * 60 * 1000) })
			.run();
		expect(expireInboundRaw()).toBe(1);
		expect(db.select().from(inboundMessage).get()?.raw).toBeNull();
		expect(db.select().from(item).all()).toHaveLength(1);
	});

	it('runs raw cleanup from its own job and queues the next daily pass', async () => {
		await deliver(issue('one'));
		await runDueJobs();
		db.update(inboundMessage)
			.set({ receivedAt: new Date(now().getTime() - 31 * 24 * 60 * 60 * 1000) })
			.run();

		enqueueJob('expire_inbound_raw', {});
		await runDueJobs();

		expect(db.select().from(inboundMessage).get()?.raw).toBeNull();
		expect(
			db
				.select({ kind: job.kind, status: job.status })
				.from(job)
				.where(eq(job.status, 'queued'))
				.get()
		).toMatchObject({ kind: 'expire_inbound_raw', status: 'queued' });
	});
});

describe('review fixes', () => {
	it('refuses to render an oversized message and records why', async () => {
		const huge = fixture('plain.eml')
			.toString('utf8')
			.replace('First paragraph', 'x'.repeat(6 * 1024 * 1024));
		await deliver(Buffer.from(huge));
		await runDueJobs();

		expect(db.select().from(inboundMessage).get()).toMatchObject({
			status: 'failed',
			error: 'This message is too large to display.'
		});
		expect(db.select().from(item).all()).toHaveLength(0);
	});

	it('stores decoded subject and sender for failed messages', async () => {
		await deliver(
			Buffer.from('Message-ID: <enc@x>\nSubject: =?UTF-8?B?Q2Fmw6k=?=\n\nbody without a sender')
		);

		expect(db.select().from(inboundMessage).get()?.subject).toBe('Café');
	});

	it('unblocking a sender queues its dropped mail and lets later mail through', async () => {
		await deliver(issue('one'));
		await runDueJobs();
		unsubscribeFeed('user-1', db.select().from(feed).get()!.id);
		await deliver(issue('two'));
		await runDueJobs();

		const dropped = db
			.select()
			.from(inboundMessage)
			.where(eq(inboundMessage.status, 'blocked'))
			.get()!;
		expect(unblockSenderOf('other-user', dropped.id)).toBe(false);
		expect(unblockSenderOf('user-1', dropped.id)).toBe(true);
		expect(db.select().from(inboundBlock).all()).toHaveLength(0);

		await runDueJobs();
		expect(
			db.select().from(inboundMessage).where(eq(inboundMessage.id, dropped.id)).get()?.status
		).toBe('ingested');
		expect(unblockSenderOf('user-1', dropped.id)).toBe(false);
	});
});
