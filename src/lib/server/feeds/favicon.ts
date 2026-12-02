import sharp from 'sharp';
import { findIconLink } from '../html-meta.ts';
import { fetchBytes, fetchPage } from '../safe-fetch.ts';

const ICON_TIMEOUT_MS = 4_000;
const ICON_MAX_BYTES = 2 * 1024 * 1024;
const PAGE_HEAD_BYTES = 64 * 1024;

/** Pulls the largest PNG out of an ICO container; BMP-based ICOs fall back to the initial badge. */
function extractPngFromIco(ico: Buffer): Buffer | null {
	if (ico.length < 6 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) return null;

	const count = ico.readUInt16LE(4);
	let best: { size: number; bytes: Buffer } | null = null;

	for (let index = 0; index < count; index++) {
		const entry = 6 + index * 16;
		if (entry + 16 > ico.length) break;

		const width = ico[entry] === 0 ? 256 : ico[entry];
		const bytesInResource = ico.readUInt32LE(entry + 8);
		const offset = ico.readUInt32LE(entry + 12);
		if (bytesInResource === 0 || offset + bytesInResource > ico.length) continue;

		const bytes = ico.subarray(offset, offset + bytesInResource);
		const isPng =
			bytes.length >= 8 &&
			bytes[0] === 0x89 &&
			bytes[1] === 0x50 &&
			bytes[2] === 0x4e &&
			bytes[3] === 0x47;
		if (!isPng) continue;

		if (!best || width >= 32 || width > best.size)
			best = { size: width, bytes: Buffer.from(bytes) };
	}

	return best?.bytes ?? null;
}

async function loadIconBytes(url: string): Promise<Buffer | null> {
	if (url.startsWith('data:')) {
		const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);
		if (!match) return null;
		const raw = match[2]
			? Buffer.from(match[3], 'base64')
			: Buffer.from(decodeURIComponent(match[3]));
		return raw.length > 0 && raw.length <= ICON_MAX_BYTES ? raw : null;
	}

	const fetched = await fetchBytes(url, {
		timeoutMs: ICON_TIMEOUT_MS,
		maxBytes: ICON_MAX_BYTES,
		headers: { accept: 'image/*' }
	});
	if (fetched.status < 200 || fetched.status >= 300 || fetched.bytes.length === 0) return null;

	const ico = extractPngFromIco(fetched.bytes);
	if (ico) return ico;
	return fetched.bytes;
}

/** Decodes and resizes whatever icon a site serves to a 32px PNG. Failures become null. */
async function toPng32(bytes: Buffer): Promise<Buffer | null> {
	try {
		return await sharp(bytes, { animated: false, limitInputPixels: 16_000_000 })
			.resize(32, 32, {
				fit: 'contain',
				background: { r: 0, g: 0, b: 0, alpha: 0 }
			})
			.png()
			.toBuffer();
	} catch {
		return null;
	}
}

/**
 * Fetches a site's declared icon, else its `/favicon.ico`, once at subscribe time. Every network
 * call goes through the safe fetcher; any failure falls back to the coloured initial badge.
 */
export async function fetchFavicon(
	siteUrl: string | null,
	feedUrl: string,
	iconHint: string | null
): Promise<Buffer | null> {
	let siteOrigin: string;
	try {
		siteOrigin = new URL(siteUrl ?? feedUrl).origin;
	} catch {
		return null;
	}

	const candidates: string[] = [];

	if (siteUrl) {
		try {
			const page = await fetchPage(siteUrl, {
				timeoutMs: ICON_TIMEOUT_MS,
				maxBytes: ICON_MAX_BYTES,
				headLimit: PAGE_HEAD_BYTES,
				headers: { accept: 'text/html,application/xhtml+xml' }
			});
			if (page.status >= 200 && page.status < 300) {
				const declared = findIconLink(page.body, page.finalUrl.href);
				if (declared) candidates.push(declared);
			}
		} catch {
			// A site page that cannot be read still gets the /favicon.ico attempt.
		}
	}

	if (iconHint) candidates.push(iconHint);
	candidates.push(`${siteOrigin}/favicon.ico`);

	for (const candidate of [...new Set(candidates)]) {
		try {
			const bytes = await loadIconBytes(candidate);
			if (!bytes) continue;
			const png = await toPng32(bytes);
			if (png) return png;
		} catch {
			// Try the next candidate.
		}
	}

	return null;
}
