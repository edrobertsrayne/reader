import { createHash, timingSafeEqual } from 'node:crypto';
import { and, count, eq, gt } from 'drizzle-orm';
import { decodeWords } from 'postal-mime';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { inboundMessage } from '../db/schema.ts';
import { enqueueJob } from '../jobs/runner.ts';
import { findUserIdByLocalPart } from './address.ts';
import { messageIdentity, scanHeaders } from './headers.ts';

/** Keep in step with `BODY_SIZE_LIMIT` and the Worker's own limit. */
export const MAX_INBOUND_BYTES = 12 * 1024 * 1024;
export const MAX_MESSAGES_PER_DAY = 500;
export const INGEST_JOB = 'ingest_email';

const DAY_MS = 24 * 60 * 60 * 1000;

export type ReceiveRequest = {
	/** `INBOUND_EMAIL_SECRET`; empty means the feature is off. */
	secret: string;
	authorization: string | null;
	contentType: string | null;
	envelopeTo: string | null;
	envelopeFrom: string | null;
	/** Read only after the cheap checks pass. */
	readBody: () => Promise<Buffer>;
};

/** The HTTP status for the Worker: 404 and 413 become permanent rejects, 429 and 5xx retries. */
export type ReceiveStatus = 202 | 401 | 404 | 413 | 415 | 429;

function authorized(authorization: string | null, secret: string): boolean {
	const match = /^Bearer (.+)$/.exec(authorization ?? '');
	if (!match) return false;
	// Hashing first gives timingSafeEqual equal-length inputs whatever the caller sent.
	const given = createHash('sha256').update(match[1]).digest();
	const expected = createHash('sha256').update(secret).digest();
	return timingSafeEqual(given, expected);
}

/** The local part of the recipient, which may be `Name <a@b>` style or a bare address. */
function localPartOf(envelopeTo: string | null): string | null {
	const address = envelopeTo?.match(/<([^>]+)>/)?.[1] ?? envelopeTo?.trim();
	const at = address?.lastIndexOf('@') ?? -1;
	return address && at > 0 ? address.slice(0, at) : null;
}

/**
 * Accepts one raw message from the Worker: authenticate, find the owner by address token, store
 * the bytes and queue the ingest job. Nothing is parsed here. A duplicate delivery is a success.
 */
export async function receiveEmail(request: ReceiveRequest): Promise<ReceiveStatus> {
	if (!request.secret) return 404;
	if (!authorized(request.authorization, request.secret)) return 401;
	if (request.contentType?.split(';')[0].trim().toLowerCase() !== 'message/rfc822') return 415;

	const localPart = localPartOf(request.envelopeTo);
	const userId = localPart ? findUserIdByLocalPart(localPart) : null;
	if (!userId) return 404;

	const raw = await request.readBody();
	if (raw.length > MAX_INBOUND_BYTES) return 413;

	const at = now();
	const recent = db
		.select({ total: count() })
		.from(inboundMessage)
		.where(
			and(
				eq(inboundMessage.userId, userId),
				gt(inboundMessage.receivedAt, new Date(at.getTime() - DAY_MS))
			)
		)
		.get();
	if ((recent?.total ?? 0) >= MAX_MESSAGES_PER_DAY) return 429;

	const headers = scanHeaders(raw, ['subject', 'from']);
	const id = crypto.randomUUID();
	const inserted = db
		.insert(inboundMessage)
		.values({
			id,
			userId,
			messageId: messageIdentity(raw),
			envelopeFrom: request.envelopeFrom?.slice(0, 320) ?? null,
			envelopeTo: request.envelopeTo?.slice(0, 320) ?? '',
			raw,
			status: 'queued',
			subject: decodeWords(headers.subject ?? '').slice(0, 200) || null,
			sender: decodeWords(headers.from ?? '').slice(0, 200) || null,
			receivedAt: at
		})
		.onConflictDoNothing()
		.run();

	if (inserted.changes > 0) enqueueJob(INGEST_JOB, { inboundMessageId: id });
	return 202;
}
