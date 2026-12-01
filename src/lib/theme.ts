export type Theme = 'system' | 'light' | 'dark';

export const THEME_COOKIE = 'theme';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function isTheme(value: string | null | undefined): value is Theme {
	return value === 'system' || value === 'light' || value === 'dark';
}

export function readThemeCookie(): Theme {
	if (typeof document === 'undefined') return 'system';

	for (const part of document.cookie.split('; ')) {
		const separator = part.indexOf('=');
		if (separator === -1) continue;
		if (part.slice(0, separator) === THEME_COOKIE) {
			const value = decodeURIComponent(part.slice(separator + 1));
			if (isTheme(value)) return value;
		}
	}

	return 'system';
}

export function applyTheme(theme: Theme): void {
	if (typeof document === 'undefined') return;

	const dark =
		theme === 'dark' ||
		(theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

	document.documentElement.classList.toggle('dark', dark);
	document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

export function writeThemeCookie(theme: Theme): void {
	document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

export function setTheme(theme: Theme): void {
	applyTheme(theme);
	writeThemeCookie(theme);
}

export function toggleTheme(): Theme {
	const dark = document.documentElement.classList.contains('dark');
	const theme: Theme = dark ? 'light' : 'dark';
	setTheme(theme);
	return theme;
}

export function watchSystemTheme(): () => void {
	const media = window.matchMedia('(prefers-color-scheme: dark)');
	const onChange = () => {
		if (readThemeCookie() === 'system') applyTheme('system');
	};

	media.addEventListener('change', onChange);
	return () => media.removeEventListener('change', onChange);
}
