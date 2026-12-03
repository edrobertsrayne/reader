<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { DropdownMenu } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import { menuHref, menuLink } from '#lib/link-menu.ts';
	import { saveUrl } from '#lib/save-client.ts';
	import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS } from '#lib/ui.ts';
	import Icon from './Icon.svelte';

	type Props = {
		/** The extracted article body; right-clicks on links inside it are intercepted. */
		container: HTMLElement | null;
		/** The article's URL, used to resolve any relative href left in the extracted HTML. */
		baseUrl: string;
	};

	let { container, baseUrl }: Props = $props();

	let open = $state(false);
	let href = $state('');
	let anchor = $state<HTMLAnchorElement | null>(null);
	let pointX = $state(0);
	let pointY = $state(0);

	// A zero-size virtual element at the pointer. Anchoring the menu to it avoids a Trigger, which
	// would have to consume every right-click in the body — including the ones the browser keeps.
	const anchorPoint = $derived({
		getBoundingClientRect: () => DOMRect.fromRect({ x: pointX, y: pointY, width: 0, height: 0 })
	});

	function onContextMenu(event: MouseEvent) {
		// Shift plus right-click is the escape hatch back to the browser's own menu.
		if (!container || event.shiftKey) return;

		const link = menuLink(event.target, container);
		if (!link) return;

		const resolved = menuHref(link.getAttribute('href'), baseUrl);
		if (!resolved) return;

		event.preventDefault();
		href = resolved;
		anchor = link;
		pointX = event.clientX;
		pointY = event.clientY;
		open = true;
	}

	$effect(() => {
		if (!container) return;

		container.addEventListener('contextmenu', onContextMenu);
		return () => container.removeEventListener('contextmenu', onContextMenu);
	});

	$effect(() => {
		if (!open) return;

		const close = () => (open = false);
		// The reader's scroller is not the window, and its scroll events do not bubble.
		window.addEventListener('scroll', close, { capture: true, passive: true });
		window.addEventListener('resize', close, { passive: true });
		return () => {
			window.removeEventListener('scroll', close, { capture: true });
			window.removeEventListener('resize', close);
		};
	});

	function openInNewTab() {
		window.open(href, '_blank', 'noopener,noreferrer');
	}

	async function openInReader() {
		const result = await saveUrl(href);
		if (!result.ok) {
			toast.error(result.message);
			return;
		}
		if (!result.itemId) {
			toast.error('Could not save that URL.');
			return;
		}

		void goto(resolve('/(reader)/item/[id]', { id: result.itemId }));
	}

	async function saveToInbox() {
		const result = await saveUrl(href);
		if (!result.ok) {
			toast.error(result.message);
			return;
		}

		toast('Saved to inbox');
	}

	/** Without a Trigger, Bits has nothing else to return focus to. */
	function returnFocus(event: Event) {
		event.preventDefault();
		const link = anchor;
		if (link?.isConnected) link.focus({ preventScroll: true });
	}
</script>

<DropdownMenu.Root {open} onOpenChange={(next) => (open = next)}>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			customAnchor={anchorPoint}
			side="bottom"
			align="start"
			sideOffset={2}
			class={[MENU_CONTENT_CLASS, 'w-[200px]']}
			data-testid="link-menu"
			onCloseAutoFocus={returnFocus}
		>
			<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={openInNewTab}>
				<Icon name="external" size={14} class="text-muted" />
				Open in new tab
			</DropdownMenu.Item>
			<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void openInReader()}>
				<Icon name="arrow-right" size={14} class="text-muted" />
				Open in reader
			</DropdownMenu.Item>
			<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void saveToInbox()}>
				<Icon name="inbox" size={14} class="text-muted" />
				Save to inbox
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
