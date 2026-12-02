/** Helpers shared by the ingest job and the feed store. No imports: both of them import this. */

export const EMAIL_FEED_PREFIX = 'email:';

/** The `feed.url` of an email feed: one feed per sender (or per mailing list). */
export function emailFeedUrl(senderKey: string): string {
	return `${EMAIL_FEED_PREFIX}${senderKey}`;
}

export function senderKeyOfFeedUrl(url: string): string {
	return url.startsWith(EMAIL_FEED_PREFIX) ? url.slice(EMAIL_FEED_PREFIX.length) : url;
}

/** The RFC 2392 `mid:` URI that stands in for an email item's URL. */
export function midUrl(messageId: string): string {
	return `mid:${encodeURIComponent(messageId)}`;
}
