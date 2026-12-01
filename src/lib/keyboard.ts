type ShortcutHandler = () => void;

const handlers = new Map<string, Set<ShortcutHandler>>();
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

function onKeydown(event: KeyboardEvent) {
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (event.isComposing) return;
	if (isEditable(event.target)) return;

	const matching = handlers.get(combo(event));
	if (!matching) return;

	event.preventDefault();
	for (const handler of matching) handler();
}

function install() {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	window.addEventListener('keydown', onKeydown);
}

/** Registers a global shortcut. Returns a function that removes it again. */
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
