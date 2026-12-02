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

/** `mod+<key>` is Ctrl or Cmd. It works inside text fields too, since typing never uses it. */
function onModKeydown(event: KeyboardEvent): boolean {
	if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
	if (event.ctrlKey && event.metaKey) return false;

	const matching = handlers.get(`mod+${event.key.toLowerCase()}`);
	if (!matching) return false;

	clearPending();
	run(matching, event);
	return true;
}

function onKeydown(event: KeyboardEvent) {
	if (event.isComposing) return;
	if (onModKeydown(event)) return;
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (event.isComposing) return;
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
	window.addEventListener('keydown', onKeydown);
}

/** Registers a global shortcut, a space-separated sequence such as `g i`, or `mod+k` (Ctrl/Cmd). */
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
