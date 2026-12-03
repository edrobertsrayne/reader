type ShortcutHandler = () => void;

const handlers = new Map<string, Set<ShortcutHandler>>();
const SEQUENCE_TIMEOUT_MS = 1_200;
let pendingKeys: string[] = [];
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let installed = false;

function isEditable(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return true;

	return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

function combo(event: KeyboardEvent): string {
	const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
	return event.shiftKey ? `shift+${key}` : key;
}

function clearPending() {
	pendingKeys = [];
	clearTimeout(pendingTimer);
	pendingTimer = undefined;
}

function isPrefix(sequence: string): boolean {
	const prefix = `${sequence} `;
	for (const key of handlers.keys()) {
		if (key.startsWith(prefix)) return true;
	}
	return false;
}

function run(matching: Set<ShortcutHandler>, event: KeyboardEvent) {
	event.preventDefault();
	for (const handler of matching) handler();
}

function isApple(): boolean {
	return /mac|iphone|ipad/i.test(navigator.platform);
}

/**
 * `mod+<key>` is Cmd on Apple platforms and Ctrl elsewhere, so macOS keeps Ctrl's text-editing
 * bindings (e.g. Ctrl+K kill line) in text fields. It works inside text fields since plain typing
 * never uses it. Shift is ignored for non-letter keys such as `/`, which needs Shift on some layouts.
 */
function onModKeydown(event: KeyboardEvent): boolean {
	const mod = isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
	// A non-letter character key can require Shift on some layouts (Ctrl+Shift+7 is `/` on German).
	const shiftOk =
		!event.shiftKey ||
		(event.key.length === 1 && event.key.toLowerCase() === event.key.toUpperCase());
	if (!mod || event.altKey || !shiftOk || event.repeat) return false;

	const matching = handlers.get(`mod+${event.key.toLowerCase()}`);
	if (!matching) return false;

	clearPending();
	run(matching, event);
	return true;
}

function isModalOpen(): boolean {
	return typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null;
}

function onKeydown(event: KeyboardEvent) {
	if (event.isComposing) return;
	// Menus handle their own arrow keys and Escape; page shortcuts must not also fire for them.
	if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
	if (onModKeydown(event)) return;
	// A modal owns the keyboard: its controls handle Enter and the dialog handles Escape, so a
	// page shortcut (Enter to open, Escape to clear) must not also run underneath it.
	if (isModalOpen()) return;
	// A confirmation dialog owns the keyboard while it is open: Bits handles Escape itself, and a
	// single-key action such as `e` must not fire behind the dialog.
	if (document.querySelector('[role="alertdialog"][data-state="open"]')) return;
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (isEditable(event.target)) return;

	const key = combo(event);
	const sequence = [...pendingKeys, key].join(' ');
	const matching = handlers.get(sequence);
	if (matching) {
		clearPending();
		run(matching, event);
		return;
	}

	if (isPrefix(sequence)) {
		event.preventDefault();
		pendingKeys = [...pendingKeys, key];
		clearTimeout(pendingTimer);
		pendingTimer = setTimeout(clearPending, SEQUENCE_TIMEOUT_MS);
		return;
	}

	// A sequence that does not complete is abandoned, so `g` then `e` never also runs `e`.
	if (pendingKeys.length > 0) {
		clearPending();
		return;
	}

	const single = handlers.get(key);
	if (single) run(single, event);
}

function install() {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	// Capture runs before Bits' document-level Escape handler closes an alert dialog, so a key
	// pressed while the dialog is open never leaks through to a page shortcut afterwards.
	window.addEventListener('keydown', onKeydown, true);
}

/** Registers a global shortcut, a space-separated sequence such as `g i`, or `mod+/` (Cmd on Apple, Ctrl elsewhere). */
export function registerShortcut(key: string, handler: ShortcutHandler): () => void {
	install();

	const matching = handlers.get(key) ?? new Set<ShortcutHandler>();
	matching.add(handler);
	handlers.set(key, matching);

	return () => {
		matching.delete(handler);
		if (matching.size === 0) handlers.delete(key);
	};
}
