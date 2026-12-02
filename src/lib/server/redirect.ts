/**
 * Turns an untrusted `redirectTo` query value into a path on this origin. Anything that could
 * leave the app (an absolute URL, a scheme, a protocol-relative path or a backslash trick) falls
 * back to the inbox, so the login flow can never be used as an open redirect.
 */
export function safeRedirectTarget(value: string | null | undefined): string {
	if (!value) return '/';
	if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';

	try {
		const url = new URL(value, 'http://reader.invalid');
		if (url.origin !== 'http://reader.invalid') return '/';
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return '/';
	}
}
