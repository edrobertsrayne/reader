/** Prefix of the extractor name recorded on content read from a PDF, e.g. `pdf.js@5.4.0`. */
export const PDF_EXTRACTOR_PREFIX = 'pdf.js@';

/** True for content extracted from a PDF, where the browser-rendered "Try harder" cannot help. */
export function isPdfExtractor(extractor: string | null | undefined): boolean {
	return Boolean(extractor?.startsWith(PDF_EXTRACTOR_PREFIX));
}
