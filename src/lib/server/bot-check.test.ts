import { describe, expect, it } from 'vitest';
import { isBotChallenge } from './bot-check.ts';

function headers(values: Record<string, string>) {
	return new Headers(values);
}

describe('isBotChallenge', () => {
	it('trusts the cf-mitigated header whatever the status', () => {
		expect(isBotChallenge(403, headers({ 'cf-mitigated': 'challenge' }), '')).toBe(true);
		expect(isBotChallenge(200, headers({ 'cf-mitigated': 'Challenge' }), '')).toBe(true);
	});

	it('recognises a Cloudflare interstitial by its markup', () => {
		const body =
			'<html><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script>';
		expect(isBotChallenge(503, headers({ server: 'cloudflare' }), body)).toBe(true);
	});

	it('leaves ordinary errors and pages alone', () => {
		expect(isBotChallenge(403, headers({ server: 'nginx' }), 'Forbidden')).toBe(false);
		expect(isBotChallenge(403, headers({ server: 'cloudflare' }), 'Forbidden')).toBe(false);
		expect(
			isBotChallenge(200, headers({ server: 'cloudflare' }), '<p>challenges.cloudflare.com</p>')
		).toBe(false);
	});
});
