import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { inboundBlock, inboundMessage } from '../db/schema.ts';
import { enqueueJob } from '../jobs/runner.ts';
import { INGEST_JOB } from './receive.ts';

export type InboundProblem = {
	id: string;
	status: 'failed' | 'blocked';
	subject: string | null;
	sender: string | null;
	error: string | null;
	receivedAt: Date;
};

/** The latest mail that did not become an item, so a missing newsletter can be explained. */
export function listInboundProblems(userId: string, limit = 20): InboundProblem[] {
	return db
		.select({
			id: inboundMessage.id,
			status: inboundMessage.status,
			subject: inboundMessage.subject,
			sender: inboundMessage.sender,
			error: inboundMessage.error,
			receivedAt: inboundMessage.receivedAt
		})
		.from(inboundMessage)
		.where(
			and(eq(inboundMessage.userId, userId), inArray(inboundMessage.status, ['failed', 'blocked']))
		)
		.orderBy(desc(inboundMessage.receivedAt))
		.limit(limit)
		.all() as InboundProblem[];
}

/**
 * Lifts the block that dropped a message and queues that sender's dropped mail again, so
 * an unsubscribe outside the undo window can still be reversed. Returns false for an unknown message.
 */
export function unblockSenderOf(userId: string, messageId: string): boolean {
	const dropped = db
		.select({ senderKey: inboundMessage.senderKey })
		.from(inboundMessage)
		.where(
			and(
				eq(inboundMessage.id, messageId),
				eq(inboundMessage.userId, userId),
				eq(inboundMessage.status, 'blocked'),
				isNotNull(inboundMessage.senderKey)
			)
		)
		.get();
	if (!dropped?.senderKey) return false;
	const senderKey = dropped.senderKey;

	const requeued = db.transaction((tx) => {
		tx.delete(inboundBlock)
			.where(and(eq(inboundBlock.userId, userId), eq(inboundBlock.senderKey, senderKey)))
			.run();

		const again = tx
			.select({ id: inboundMessage.id })
			.from(inboundMessage)
			.where(
				and(
					eq(inboundMessage.userId, userId),
					eq(inboundMessage.status, 'blocked'),
					eq(inboundMessage.senderKey, senderKey),
					isNotNull(inboundMessage.raw)
				)
			)
			.all();
		if (again.length > 0) {
			tx.update(inboundMessage)
				.set({ status: 'queued' })
				.where(
					inArray(
						inboundMessage.id,
						again.map((row) => row.id)
					)
				)
				.run();
		}
		return again;
	});

	for (const { id } of requeued) enqueueJob(INGEST_JOB, { inboundMessageId: id });
	return true;
}
