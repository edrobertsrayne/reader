/**
 * Connectivity signals for the UI. The service worker treats a failed navigation as offline too,
 * which covers "lie-fi" (onLine is true but requests fail); these helpers only report the browser's
 * own view, so a failed sync never flips the interface.
 */
export function isOffline(): boolean {
	return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Subscribes to the window online/offline events and returns an unsubscribe function. */
export function onConnectivityChange(callback: (online: boolean) => void): () => void {
	if (typeof window === 'undefined') return () => {};

	const handleOnline = () => callback(true);
	const handleOffline = () => callback(false);

	window.addEventListener('online', handleOnline);
	window.addEventListener('offline', handleOffline);

	return () => {
		window.removeEventListener('online', handleOnline);
		window.removeEventListener('offline', handleOffline);
	};
}
