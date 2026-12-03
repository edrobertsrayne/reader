import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import type { LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch, type Response as UndiciResponse } from 'undici';
import { FETCH_ALLOW_LOOPBACK } from '$app/env/private';
import { PDF_MAX_BYTES, mayBePdf } from './pdf.ts';

export const USER_AGENT = 'reader/0.1 (+self-hosted)';
export const FETCH_TIMEOUT_MS = 15_000;
export const FETCH_MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** A URL refused before any connection: private address, wrong scheme or credentials. */
export class UrlBlockedError extends Error {}

/** The host could not be resolved or connected to. */
export class FetchUnreachableError extends Error {}

/** The fetch exceeded its time budget. */
export class FetchTimeoutError extends Error {}

export type FetchedPage = {
	finalUrl: URL;
	status: number;
	contentType: string | null;
	body: string;
	etag: string | null;
	lastModified: string | null;
	/** Every response header, for checks such as bot-protection detection. */
	headers: { get(name: string): string | null };
};

export type FetchedBytes = {
	finalUrl: URL;
	status: number;
	contentType: string | null;
	bytes: Buffer;
	etag: string | null;
	lastModified: string | null;
	/** Every response header, for checks such as bot-protection detection. */
	headers: { get(name: string): string | null };
};

type FetchOptions = {
	timeoutMs?: number;
	maxBytes?: number;
	/** Stop reading the body after this many bytes instead of requiring the whole response. */
	headLimit?: number;
	/** Extra request headers, used by feed conditional GETs. */
	headers?: Record<string, string>;
	etag?: string | null;
	lastModified?: string | null;
};

const V4_BLOCK: Array<[number, number]> = [
	[0x00000000, 8],
	[0x0a000000, 8],
	[0x64400000, 10],
	[0x7f000000, 8],
	[0xa9fe0000, 16],
	[0xac100000, 12],
	[0xc0000000, 24],
	[0xc0000200, 24],
	[0xc0586300, 24],
	[0xc0a80000, 16],
	[0xc6120000, 15],
	[0xc6336400, 24],
	[0xcb007100, 24],
	[0xe0000000, 4],
	[0xf0000000, 4],
	[0xffffffff, 32]
];

function v4(number: number): number {
	return number >>> 0;
}

function parseV4(ip: string): number | null {
	const parts = ip.split('.').map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
		return null;
	}

	return v4(parts.reduce((acc, n) => (acc << 8) + n, 0));
}

function parseV6(input: string): number[] | null {
	let ip = input.split('%')[0].toLowerCase();

	if (ip.includes('.')) {
		const lastColon = ip.lastIndexOf(':');
		const tail = parseV4(ip.slice(lastColon + 1));
		if (tail === null) return null;
		ip =
			ip.slice(0, lastColon + 1) + (tail >>> 16).toString(16) + ':' + (tail & 0xffff).toString(16);
	}

	const [head, tail] = ip.split('::');
	const h = head ? head.split(':') : [];
	const t = tail === undefined ? [] : tail ? tail.split(':') : [];

	if (tail === undefined && h.length !== 8) return null;
	if (tail !== undefined && h.length + t.length > 7) return null;

	const groups =
		tail === undefined
			? h
			: [...h, ...Array.from({ length: 8 - h.length - t.length }, () => '0'), ...t];
	if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;

	return groups.map((g) => parseInt(g, 16));
}

function v4Blocked(value: number): boolean {
	return V4_BLOCK.some(([base, bits]) => {
		const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
		return (value & mask) >>> 0 === (base & mask) >>> 0;
	});
}

function v6Blocked(groups: number[]): boolean {
	const [a, b, c, d, e, f, hi, lo] = groups;

	if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0) {
		if (hi === 0 && (lo === 0 || lo === 1)) return true; // :: and ::1
		if (hi === 0xffff) return v4Blocked(v4((hi << 16) | lo)); // IPv4-mapped
		return true; // ::/96, IPv4-compatible
	}
	if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
	if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
	if ((a & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
	if ((a & 0xff00) === 0xff00) return true; // multicast
	if (a === 0x2001 && b === 0x0db8) return true; // documentation
	if (a === 0x0100 && b === 0 && c === 0 && d === 0) return true; // discard
	if (a === 0x2001 && b === 0) return true; // Teredo
	if (a === 0x0064 && b === 0xff9b && c === 0 && d === 0 && e === 0 && f === 0) {
		return v4Blocked(v4((hi << 16) | lo)); // NAT64
	}
	if (a === 0x2002) return v4Blocked(v4((b << 16) | c)); // 6to4

	return false;
}

/** True for loopback, private, link-local, unique-local, multicast and reserved addresses. */
export function isPrivateIp(input: string): boolean {
	const ip = input.replace(/^\[|\]$/g, '');
	const family = isIP(ip);

	if (family === 4) {
		const parsed = parseV4(ip);
		return parsed === null ? true : v4Blocked(parsed);
	}
	if (family === 6) {
		const parsed = parseV6(ip);
		return parsed === null ? true : v6Blocked(parsed);
	}

	return true;
}

function isAllowedLoopback(url: URL): boolean {
	const allowed = FETCH_ALLOW_LOOPBACK.trim().toLowerCase();
	return allowed.length > 0 && url.host.toLowerCase() === allowed;
}

/** The hostname half of the test allow-list, if one is configured. */
function allowedLoopbackHostname(): string | null {
	const allowed = FETCH_ALLOW_LOOPBACK.trim().toLowerCase();
	if (!allowed) return null;
	try {
		return new URL(`http://${allowed}`).hostname.replace(/^\[|\]$/g, '');
	} catch {
		return null;
	}
}

async function assertPublicHost(hostname: string, url: URL): Promise<void> {
	if (isAllowedLoopback(url)) return;

	const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
	if (!host) throw new UrlBlockedError('The URL has no host');

	if (isIP(host)) {
		if (isPrivateIp(host)) throw new UrlBlockedError(`Private address: ${host}`);
		return;
	}

	let addresses: Array<{ address: string }>;
	try {
		addresses = await lookup(host, { all: true, order: 'verbatim' });
	} catch {
		throw new FetchUnreachableError(`Could not resolve ${host}`);
	}

	if (addresses.length === 0) throw new FetchUnreachableError(`Could not resolve ${host}`);
	for (const { address } of addresses) {
		if (isPrivateIp(address)) {
			throw new UrlBlockedError(`Private address: ${host} -> ${address}`);
		}
	}
}

type LookupOptions = { family?: number; hints?: number; all?: boolean };

/**
 * The DNS lookup Chromium would otherwise do is done here, after validation, and its answer is
 * handed straight to the socket. A hostname that rebounds between the pre-check and the connection
 * therefore cannot connect to a private address: this lookup refuses every private answer.
 */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
	const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
	const allowed = allowedLoopbackHostname();

	lookup(host, { all: true, order: 'verbatim' })
		.then((addresses) => {
			if (addresses.length === 0) {
				callback(Object.assign(new Error(`Could not resolve ${host}`), { code: 'ENOTFOUND' }), '');
				return;
			}

			if (allowed !== host) {
				for (const { address } of addresses) {
					if (isPrivateIp(address)) {
						callback(
							Object.assign(new UrlBlockedError(`Private address: ${host} -> ${address}`), {
								code: 'EACCES'
							}),
							''
						);
						return;
					}
				}
			}

			if ((options as LookupOptions).all) {
				callback(null, addresses);
				return;
			}
			callback(null, addresses[0].address, addresses[0].family);
		})
		.catch((error: Error) => {
			callback(Object.assign(error, { code: 'ENOTFOUND' }), '');
		});
};

/** Connections made by this app resolve through the address check above and nowhere else. */
const dispatcher = new Agent({ connect: { lookup: guardedLookup } });

function validateUrl(url: URL): void {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new UrlBlockedError('Only http and https URLs can be fetched');
	}
	if (url.username || url.password) {
		throw new UrlBlockedError('URLs with credentials are not allowed');
	}
}

function timeoutError(): FetchTimeoutError {
	return new FetchTimeoutError('The page took too long to respond');
}

/**
 * The one address check for a URL that is about to leave the server, shared by `fetchPage` and
 * the Playwright renderer. Throws `UrlBlockedError` for schemes or addresses that are not allowed.
 */
export async function assertPublicTarget(url: URL): Promise<void> {
	validateUrl(url);
	await assertPublicHost(url.hostname, url);
}

async function readCapped(
	response: UndiciResponse,
	maxBytes: number,
	headLimit: number | undefined
): Promise<Buffer> {
	const declared = Number(response.headers.get('content-length') ?? NaN);
	if (Number.isFinite(declared) && declared > maxBytes && headLimit === undefined) {
		await response.body?.cancel();
		throw new Error(`Response too large (${declared} bytes)`);
	}
	if (!response.body) return Buffer.alloc(0);

	const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
	const cap = headLimit ?? maxBytes;
	const chunks: Buffer[] = [];
	let total = 0;

	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;

			total += value.byteLength;
			if (total > cap) {
				if (headLimit !== undefined) {
					chunks.push(Buffer.from(value.subarray(0, value.byteLength - (total - cap))));
					await reader.cancel();
					break;
				}
				await reader.cancel();
				throw new Error(`Response too large (>${maxBytes} bytes)`);
			}
			chunks.push(Buffer.from(value));
		}
		return Buffer.concat(chunks);
	} finally {
		reader.releaseLock();
	}
}

function translateFetchError(error: unknown): never {
	if (
		error instanceof UrlBlockedError ||
		error instanceof FetchUnreachableError ||
		error instanceof FetchTimeoutError
	) {
		throw error;
	}
	if (error instanceof TypeError && error.cause instanceof UrlBlockedError) throw error.cause;
	if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
		throw timeoutError();
	}
	if (error instanceof TypeError) throw new FetchUnreachableError(error.message);
	throw error;
}

/** Runs the redirect loop with the safety re-check on every hop; the caller reads the body. */
async function requestValidated(
	input: string,
	controller: AbortController,
	options: FetchOptions
): Promise<{ response: UndiciResponse; finalUrl: URL }> {
	let current: URL;
	try {
		current = new URL(input);
	} catch {
		throw new UrlBlockedError('Enter a valid http or https URL');
	}

	validateUrl(current);

	const headers: Record<string, string> = {
		'user-agent': USER_AGENT,
		accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
		'accept-language': 'en',
		...options.headers
	};
	if (options.etag) headers['if-none-match'] = options.etag;
	if (options.lastModified) headers['if-modified-since'] = options.lastModified;

	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		await assertPublicHost(current.hostname, current);

		// The dispatcher pins the connection to the addresses validated by its own lookup.
		const response = await undiciFetch(current, {
			redirect: 'manual',
			credentials: 'omit',
			signal: controller.signal,
			headers,
			dispatcher
		});

		if ([301, 302, 303, 307, 308].includes(response.status)) {
			const location = response.headers.get('location');
			await response.body?.cancel();
			if (!location) throw new FetchUnreachableError('Redirect without a location');
			current = new URL(location, current);
			validateUrl(current);
			continue;
		}

		return { response, finalUrl: current };
	}

	throw new FetchUnreachableError('Too many redirects');
}

/** Runs one validated fetch with a shared timeout and translates every failure. */
async function requestWith<T>(
	input: string,
	options: FetchOptions,
	read: (response: UndiciResponse, finalUrl: URL) => Promise<T>
): Promise<{ response: UndiciResponse; finalUrl: URL; value: T }> {
	const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(timeoutError()), timeoutMs);

	try {
		const { response, finalUrl } = await requestValidated(input, controller, options);
		const value = await read(response, finalUrl);
		return { response, finalUrl, value };
	} catch (error) {
		translateFetchError(error);
	} finally {
		clearTimeout(timeout);
	}
}

/**
 * Fetches a user-supplied URL through the only outbound path in the app. Refuses private,
 * loopback, link-local and unique-local addresses, re-checked on every redirect hop, and pins the
 * connection to the checked address. Caps the whole chain at 15 seconds and the body at 5 MB.
 */
export async function fetchPage(input: string, options: FetchOptions = {}): Promise<FetchedPage> {
	const maxBytes = options.maxBytes ?? FETCH_MAX_BYTES;
	const { response, finalUrl, value } = await requestWith(input, options, (target) =>
		readCapped(target, maxBytes, options.headLimit)
	);

	return {
		finalUrl,
		status: response.status,
		contentType: response.headers.get('content-type'),
		body: value.toString('utf8'),
		etag: response.headers.get('etag'),
		lastModified: response.headers.get('last-modified'),
		headers: response.headers
	};
}

/** The binary sibling of `fetchPage`, used for favicons. Shares every address and size check. */
export async function fetchBytes(input: string, options: FetchOptions = {}): Promise<FetchedBytes> {
	const maxBytes = options.maxBytes ?? FETCH_MAX_BYTES;
	const { response, finalUrl, value } = await requestWith(input, options, (target) =>
		readCapped(target, maxBytes, undefined)
	);

	return {
		finalUrl,
		status: response.status,
		contentType: response.headers.get('content-type'),
		bytes: value,
		etag: response.headers.get('etag'),
		lastModified: response.headers.get('last-modified'),
		headers: response.headers
	};
}

/**
 * Fetches an article that may be an HTML page or a PDF, as bytes. A response whose headers say it
 * is a PDF may be up to `PDF_MAX_BYTES`; anything else keeps the ordinary page cap.
 */
export async function fetchDocument(
	input: string,
	options: FetchOptions = {}
): Promise<FetchedBytes> {
	const maxBytes = options.maxBytes ?? FETCH_MAX_BYTES;
	const { response, finalUrl, value } = await requestWith(input, options, (target, url) =>
		readCapped(
			target,
			mayBePdf(target.headers.get('content-type'), url)
				? Math.max(maxBytes, PDF_MAX_BYTES)
				: maxBytes,
			undefined
		)
	);

	return {
		finalUrl,
		status: response.status,
		contentType: response.headers.get('content-type'),
		bytes: value,
		etag: response.headers.get('etag'),
		lastModified: response.headers.get('last-modified'),
		headers: response.headers
	};
}
