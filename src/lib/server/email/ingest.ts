import { and, eq, isNotNull, lt } from 'drizzle-orm';
import PostalMime, { type Email } from 'postal-mime';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { feed, inboundBlock, inboundMessage, item, itemContent, type Feed } from '../db/schema.ts';
import { fetchFavicon } from '../feeds/favicon.ts';
import { FETCH_MAX_BYTES } from '../safe-fetch.ts';
import { displayTitle } from '../feeds/store.ts';
import { ensureInboundRawExpiryScheduled } from '../jobs/schedule.ts';
import { PermanentJobError, registerJob } from '../jobs/runner.ts';
import { renderEmail } from './render.ts';
import { INGEST_JOB } from './receive.ts';
import { emailFeedUrl, midUrl } from './sender.ts';

/** Raw mail older than this is dropped; the rendered item and its content stay. */
export const RAW_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const RAW_EXPIRY_INTERVAL_MS = 24 * 60 * 60 * 1000;

const FALLBACK_BASE_URL = 'https://mail.invalid/';

type Sender = { key: string; name: string; address: string | null };

function mailboxOf(parsed: Email): { name: string; address: string } | null {
	const from = parsed.from;
	if (!from) return null;
	const mailbox = from.group ? from.group[0] : from;
	return mailbox?.address ? { name: mailbox.name, address: mailbox.address.toLowerCase() } : null;
}

/**
 * One feed per mailing list when the message has a `List-Id` (stable across the different From
 * addresses some platforms use), otherwise one per From address.
 */
function senderOf(parsed: Email): Sender {
	const mailbox = mailboxOf(parsed);
	const listId = parsed.headers.find((header) => header.key === 'list-id')?.value;
	const listKey = listId ? (/<([^>]+)>/.exec(listId)?.[1] ?? listId).trim().toLowerCase() : '';

	if (listKey) {
		return {
			key: `list:${listKey}`,
			name: mailbox?.name || (listId?.replace(/<[^>]*>/, '').trim() ?? '') || listKey,
			address: mailbox?.address ?? null
		};
	}
	if (!mailbox) throw new PermanentJobError('This message has no sender.');
	return { key: mailbox.address, name: mailbox.name || mailbox.address, address: mailbox.address };
}

function siteUrlOf(address: string | null): string | null {
	const domain = address?.split('@').pop();
	if (!domain) return null;
	try {
		return new URL(`https://${domain}`).origin;
	} catch {
		return null;
	}
}

function findFeed(userId: string, senderKey: string): Feed | undefined {
	return db
		.select()
		.from(feed)
		.where(and(eq(feed.userId, userId), eq(feed.url, emailFeedUrl(senderKey))))
		.get();
}

function receivedAtOr(parsedDate: string | undefined, received: Date): Date {
	const date = parsedDate ? new Date(parsedDate) : null;
	// A sender's clock must not put an item in the future.
	return date && !Number.isNaN(date.getTime()) && date < received ? date : received;
}

function markFailed(messageId: string, message: string): void {
	db.update(inboundMessage)
		.set({ status: 'failed', error: message })
		.where(and(eq(inboundMessage.id, messageId), eq(inboundMessage.status, 'queued')))
		.run();
}

async function ingest(inboundMessageId: string): Promise<void> {
	const row = db.select().from(inboundMessage).where(eq(inboundMessage.id, inboundMessageId)).get();
	if (!row || row.status !== 'queued') return;
	if (!row.raw) throw new PermanentJobError('The raw message is no longer stored.');

	let parsed: Email;
	try {
		parsed = await PostalMime.parse(row.raw);
	} catch {
		throw new PermanentJobError('This message could not be parsed.');
	}

	const { userId } = row;
	const sender = senderOf(parsed);
	const subject = parsed.subject?.trim() ?? '';
	const identity = {
		subject: subject.slice(0, 200) || null,
		sender: (sender.address ?? sender.name).slice(0, 200)
	};

	const blocked = db
		.select({ key: inboundBlock.senderKey })
		.from(inboundBlock)
		.where(and(eq(inboundBlock.userId, userId), eq(inboundBlock.senderKey, sender.key)))
		.get();
	if (blocked) {
		db.update(inboundMessage)
			.set({ status: 'blocked', senderKey: sender.key, ...identity })
			.where(eq(inboundMessage.id, row.id))
			.run();
		return;
	}

	// Rendering parses the HTML several times on the one event loop; cap it like fetched pages.
	if (
		Buffer.byteLength(parsed.html ?? '') + Buffer.byteLength(parsed.text ?? '') >
		FETCH_MAX_BYTES
	) {
		throw new PermanentJobError('This message is too large to display.');
	}

	const siteUrl = siteUrlOf(sender.address);
	const baseUrl = siteUrl ?? FALLBACK_BASE_URL;
	const rendered = renderEmail(parsed, baseUrl);

	let feedRow = findFeed(userId, sender.key);
	if (!feedRow) {
		// Fetched once, outside the transaction; a missing icon falls back to the initial badge.
		const faviconPng = siteUrl
			? await fetchFavicon(siteUrl, siteUrl, null).catch(() => null)
			: null;
		const at = now();
		db.insert(feed)
			.values({
				id: crypto.randomUUID(),
				userId,
				kind: 'email',
				url: emailFeedUrl(sender.key),
				siteUrl,
				title: sender.name,
				faviconPng,
				createdAt: at,
				updatedAt: at
			})
			.onConflictDoNothing()
			.run();
		feedRow = findFeed(userId, sender.key);
	}
	if (!feedRow) throw new Error('Email feed was not created');
	const owner = feedRow;

	const at = now();
	const url = midUrl(row.messageId);
	const sourceName = displayTitle(owner);

	db.transaction((tx) => {
		let itemId = tx
			.select({ id: item.id })
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.normalizedUrl, url)))
			.get()?.id;

		if (!itemId) {
			itemId = crypto.randomUUID();
			tx.insert(item)
				.values({
					id: itemId,
					userId,
					url,
					normalizedUrl: url,
					feedId: owner.id,
					guid: row.messageId,
					title: subject.replace(/^\s*(?:(?:fwd?|fw)\s*:\s*)+/i, '') || '(no subject)',
					author: sender.name || null,
					siteName: sourceName,
					sourceName,
					sourceFaviconPng: owner.faviconPng,
					excerpt: rendered.excerpt || null,
					leadImageUrl: rendered.leadImage,
					wordCount: rendered.wordCount || null,
					publishedAt: receivedAtOr(parsed.date, row.receivedAt),
					enteredInboxAt: at,
					state: 'inbox',
					progress: 0,
					extractStatus: 'ok',
					createdAt: at,
					updatedAt: at
				})
				.run();
			tx.insert(itemContent)
				.values({
					itemId,
					html: rendered.html,
					text: rendered.text,
					extractor: rendered.extractor,
					extractedAt: at
				})
				.run();
		}

		tx.update(inboundMessage)
			.set({ status: 'ingested', itemId, error: null, ...identity })
			.where(eq(inboundMessage.id, row.id))
			.run();
	});
}

function messageIdOf(payload: Record<string, unknown>): string {
	return typeof payload.inboundMessageId === 'string' ? payload.inboundMessageId : '';
}

export function registerEmailJobs(): void {
	registerJob(INGEST_JOB, {
		async run(payload) {
			const id = messageIdOf(payload);
			if (id) await ingest(id);
		},

		onFinalFailure(payload, error) {
			const id = messageIdOf(payload);
			if (!id) return;
			markFailed(
				id,
				error instanceof PermanentJobError ? error.message : 'Could not process this message.'
			);
		}
	});

	registerJob('expire_inbound_raw', {
		run() {
			try {
				expireInboundRaw();
			} finally {
				// Keep the daily cleanup scheduled even when this run failed and will be retried.
				ensureInboundRawExpiryScheduled(new Date(now().getTime() + RAW_EXPIRY_INTERVAL_MS));
			}
		}
	});
}

/** Drops stored raw bytes past the retention window. */
export function expireInboundRaw(): number {
	const cutoff = new Date(now().getTime() - RAW_RETENTION_MS);
	return db
		.update(inboundMessage)
		.set({ raw: null })
		.where(and(isNotNull(inboundMessage.raw), lt(inboundMessage.receivedAt, cutoff)))
		.run().changes;
}
