import { tryNormalizeUrl } from '#lib/url.ts';

/** localStorage key holding the normalized URLs the clipboard prompt has already offered. */
export const ASKED_KEY = 'reader:clipboard-asked';

/** The asked store keeps the most recent entries only, so it cannot grow without bound. */
export const ASKED_LIMIT = 200;

const MAX_URL_LENGTH = 2048;

/**
 * Storage surface used by the asked store. Injectable so tests never touch the real localStorage,
 * and so a browser without storage can still run the prompt.
 */
export type AskedStorage = {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
};

/** Session-only memory, so a failed write still prevents asking about the same URL twice. */
const askedThisSession = new Set<string>();

function defaultStorage(): AskedStorage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

function storageKey(url: string): string {
	return tryNormalizeUrl(url) ?? url.trim();
}

function readAsked(storage: AskedStorage): string[] {
	try {
		const raw = storage.getItem(ASKED_KEY);
		if (!raw) return [];

		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];

		return parsed.filter((entry): entry is string => typeof entry === 'string');
	} catch {
		return [];
	}
}

/**
 * Returns a normalized http(s) URL when the clipboard holds exactly one link, otherwise null.
 * Requires a scheme, so bare hosts and plain words are ignored. Links on the app's own origin are
 * skipped, because offering to save the page you are already looking at is noise.
 */
export function clipboardUrl(text: string, appOrigin?: string): string | null {
	const trimmed = text.trim();
	if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
	if (/\s/.test(trimmed)) return null;
	if (!/^https?:\/\//i.test(trimmed)) return null;

	const normalized = tryNormalizeUrl(trimmed);
	if (!normalized) return null;

	if (appOrigin) {
		try {
			if (new URL(normalized).origin === appOrigin) return null;
		} catch {
			return null;
		}
	}

	return normalized;
}

/** True when the prompt has already offered this URL, accepted or dismissed. */
export function hasBeenAsked(
	url: string,
	storage: AskedStorage | null = defaultStorage()
): boolean {
	const key = storageKey(url);
	if (askedThisSession.has(key)) return true;
	if (!storage) return false;

	return readAsked(storage).includes(key);
}

/** Records a URL as asked. Storage failures are swallowed; the session set still applies. */
export function markAsked(url: string, storage: AskedStorage | null = defaultStorage()): void {
	const key = storageKey(url);
	askedThisSession.add(key);
	if (!storage) return;

	try {
		const asked = readAsked(storage).filter((entry) => entry !== key);
		asked.push(key);

		while (asked.length > ASKED_LIMIT) asked.shift();

		storage.setItem(ASKED_KEY, JSON.stringify(asked));
	} catch {
		// The session set already prevents a repeat; a failed write only loses persistence.
	}
}
