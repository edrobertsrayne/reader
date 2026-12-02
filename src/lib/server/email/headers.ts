import { createHash } from 'node:crypto';

const MAX_HEADER_BYTES = 256 * 1024;

/**
 * First value of each requested header, read from the header block only (up to the first blank
 * line) so the endpoint never parses MIME. Folded lines are joined; names are matched case-blind.
 */
export function scanHeaders(raw: Buffer, names: string[]): Record<string, string> {
	const head = raw.subarray(0, Math.min(raw.length, MAX_HEADER_BYTES)).toString('latin1');
	const end = head.search(/\r?\n\r?\n/);
	const block = end === -1 ? head : head.slice(0, end);
	const wanted = new Set(names.map((name) => name.toLowerCase()));
	const found: Record<string, string> = {};

	const unfolded = block.replace(/\r?\n[ \t]+/g, ' ');
	for (const line of unfolded.split(/\r?\n/)) {
		const colon = line.indexOf(':');
		if (colon <= 0) continue;
		const name = line.slice(0, colon).trim().toLowerCase();
		if (!wanted.has(name) || name in found) continue;
		found[name] = line.slice(colon + 1).trim();
	}
	return found;
}

/** Byte offset where the body starts, or the message length when there is no body. */
function bodyOffset(raw: Buffer): number {
	const limit = Math.min(raw.length, MAX_HEADER_BYTES);
	const text = raw.subarray(0, limit).toString('latin1');
	const match = /\r?\n\r?\n/.exec(text);
	return match ? match.index + match[0].length : raw.length;
}

/**
 * The identity used to drop duplicate deliveries: the Message-ID without angle brackets. A
 * message without one is identified by its From, Date, Subject and body. Headers Cloudflare adds in
 * transit (Received, ARC) differ between deliveries of the same message, so they are not hashed.
 */
export function messageIdentity(raw: Buffer): string {
	const headers = scanHeaders(raw, ['message-id', 'from', 'date', 'subject']);
	const id = headers['message-id']?.replace(/^\s*<|>\s*$/g, '').trim();
	if (id) return id;

	const hash = createHash('sha256');
	hash.update(`${headers.from ?? ''}\n${headers.date ?? ''}\n${headers.subject ?? ''}\n`);
	hash.update(raw.subarray(bodyOffset(raw)));
	return `sha256:${hash.digest('hex')}`;
}
