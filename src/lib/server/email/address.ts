import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { INBOUND_EMAIL_DOMAIN, INBOUND_EMAIL_SECRET } from '$app/env/private';
import { db } from '../db/index.ts';
import { settings } from '../db/schema.ts';
import { getSettings } from '../settings.ts';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** Whether the owner has switched inbound email on by setting its secret. */
export function inboundEnabled(): boolean {
	return INBOUND_EMAIL_SECRET !== '';
}

/** 16 lower-case base32 characters: 80 bits from the OS random source. */
export function generateInboundToken(): string {
	const bytes = randomBytes(10);
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
		value &= (1 << bits) - 1;
	}
	return out;
}

/** The full address for a token, or null while no receiving domain is configured. */
export function inboundAddress(token: string | null): string | null {
	if (!token || !INBOUND_EMAIL_DOMAIN) return null;
	return `${token}@${INBOUND_EMAIL_DOMAIN}`;
}

/** Sets a fresh token, which retires the previous address immediately. */
export function regenerateInboundToken(userId: string): string {
	getSettings(userId);
	const token = generateInboundToken();
	db.update(settings).set({ inboundToken: token }).where(eq(settings.userId, userId)).run();
	return token;
}

/** The user's current token, generating one on first use. */
export function ensureInboundToken(userId: string): string {
	return getSettings(userId).inboundToken ?? regenerateInboundToken(userId);
}

/**
 * Finds the user for the local part of an envelope recipient. Senders may change the case, and
 * `+tag` suffixes are ignored (the alphabet has no `+`, so splitting is unambiguous).
 */
export function findUserIdByLocalPart(localPart: string): string | null {
	const token = localPart.split('+')[0].toLowerCase();
	if (!token) return null;
	return (
		db
			.select({ userId: settings.userId })
			.from(settings)
			.where(eq(settings.inboundToken, token))
			.get()?.userId ?? null
	);
}
