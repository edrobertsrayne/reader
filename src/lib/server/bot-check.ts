/** Shown when a site answers with a bot check instead of the page. */
export const BOT_CHALLENGE_MESSAGE =
	'This site blocks automated readers, so the page could not be fetched. Open the original in your browser instead.';

type HeaderSource = { get(name: string): string | null };

const CHALLENGE_STATUSES = new Set([403, 429, 503]);

/** Markers that appear in Cloudflare's "Just a moment…" interstitial and its challenge scripts. */
const CHALLENGE_MARKERS = [
	'challenges.cloudflare.com',
	'/cdn-cgi/challenge-platform/',
	'window._cf_chl_opt',
	'cf-browser-verification'
];

/**
 * True when the response is a bot-protection interstitial (currently Cloudflare's) rather than the
 * requested document. These pages need a real browser to run a JavaScript check, so retrying the
 * fetch never helps.
 */
export function isBotChallenge(status: number, headers: HeaderSource, body: string): boolean {
	const mitigated = headers.get('cf-mitigated')?.trim().toLowerCase();
	if (mitigated === 'challenge') return true;

	if (!CHALLENGE_STATUSES.has(status)) return false;
	const server = headers.get('server')?.toLowerCase() ?? '';
	if (!server.includes('cloudflare')) return false;

	const head = body.slice(0, 64 * 1024);
	return CHALLENGE_MARKERS.some((marker) => head.includes(marker));
}
