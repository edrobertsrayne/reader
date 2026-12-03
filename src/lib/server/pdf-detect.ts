import { baseContentType } from './feed-detect.ts';

export const PDF_UNSUPPORTED = "PDF import isn't supported yet.";

/** True when the URL path ends in `.pdf`, ignoring case, query string and hash. */
export function isPdfUrl(url: string): boolean {
	try {
		return new URL(url).pathname.toLowerCase().endsWith('.pdf');
	} catch {
		return false;
	}
}

/** True when the response is served as `application/pdf`, ignoring parameters and case. */
export function isPdfContentType(contentType: string | null | undefined): boolean {
	return baseContentType(contentType) === 'application/pdf';
}
