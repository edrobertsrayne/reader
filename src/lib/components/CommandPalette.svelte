<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Command, Dialog, computeCommandScore } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import { currentItem, setCurrentItem } from '#lib/current-item.svelte.ts';
	import { hostname } from '#lib/format.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { getRecentItems } from '#lib/recent-items.ts';
	import { saveUrl } from '#lib/save-client.ts';
	import { showUndoToast, triage, triageMessage } from '#lib/triage-client.ts';
	import { tryNormalizeUrl } from '#lib/url.ts';
	import {
		COMMAND_GROUP_CLASS,
		COMMAND_INPUT_CLASS,
		COMMAND_ITEM_CLASS,
		DIALOG_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';

	type FeedLink = { id: string; title: string; faviconUrl: string | null };

	type Props = {
		open?: boolean;
		feeds?: FeedLink[];
		onSave: () => void;
		onAddFeed: () => void;
		onToggleTheme: () => void;
		onHelp: () => void;
		onToggleSidebar?: () => void;
		onSignOut?: () => void;
	};

	let {
		open = $bindable(false),
		feeds = [],
		onSave,
		onAddFeed,
		onToggleTheme,
		onHelp,
		onToggleSidebar,
		onSignOut
	}: Props = $props();

	type PaletteCommand = {
		value: string;
		label: string;
		icon: string;
		kbd: string[];
		keywords?: string[];
		detail?: string;
		run: () => void | Promise<void>;
	};

	/**
	 * The typed-URL row must ignore the fuzzy filter: its value holds the normalised URL, which
	 * drops the raw query's fragment and tracking params, so the raw text would score 0 and hide
	 * the row. The sentinel keyword marks that row for the filter below.
	 */
	const URL_ROW_KEYWORD = 'save-typed-url';
	function filterCommands(value: string, search: string, keywords?: string[]) {
		return keywords?.includes(URL_ROW_KEYWORD) ? 1 : computeCommandScore(value, search, keywords);
	}

	const views = [
		{ href: resolve('/(app)'), label: 'Inbox', icon: 'inbox', kbd: ['G', 'I'] },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			label: 'Saved',
			icon: 'bookmark',
			kbd: ['G', 'S']
		},
		{
			href: resolve('/(app)/[view]', { view: 'done' }),
			label: 'Done',
			icon: 'check',
			kbd: ['G', 'D']
		},
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			label: 'Pinned',
			icon: 'pin',
			kbd: ['G', 'P']
		},
		{
			href: resolve('/(app)/[view]', { view: 'all' }),
			label: 'All',
			icon: 'list',
			kbd: ['G', 'A']
		},
		{ href: resolve('/(app)/search'), label: 'Search', icon: 'search', kbd: ['/'] },
		{ href: resolve('/(app)/bookmarklet'), label: 'Bookmarklet', icon: 'bookmark', kbd: [] },
		{ href: resolve('/(app)/settings'), label: 'Settings', icon: 'settings', kbd: [] }
	];

	const chipViews: Record<string, { label: string; icon: string }> = {
		'/': { label: 'Inbox', icon: 'inbox' },
		'/saved': { label: 'Saved', icon: 'bookmark' },
		'/done': { label: 'Done', icon: 'check' },
		'/pinned': { label: 'Pinned', icon: 'pin' },
		'/all': { label: 'All', icon: 'list' },
		'/search': { label: 'Search', icon: 'search' },
		'/bookmarklet': { label: 'Bookmarklet', icon: 'bookmark' },
		'/settings': { label: 'Settings', icon: 'settings' }
	};

	const currentFeed = $derived(
		page.url.pathname.startsWith('/feeds/')
			? (feeds.find((feed) => page.url.pathname === `/feeds/${feed.id}`) ?? null)
			: null
	);
	const chipView = $derived(currentFeed ? null : (chipViews[page.url.pathname] ?? null));

	let query = $state('');
	const recentItems = $derived(open ? getRecentItems() : []);
	let highlightEl = $state<HTMLDivElement | null>(null);
	let highlight = $state({ top: 0, height: 0 });
	const HIGHLIGHT_TRANSITION =
		'transform var(--d-fast) var(--ease-out), height var(--d-fast) var(--ease-out)';

	/** Turns a label into plain and matched segments; never markup, so the text is escaped. */
	function segments(label: string): { text: string; hit: boolean }[] {
		const needle = query.trim().toLowerCase();
		if (!needle) return [{ text: label, hit: false }];

		const at = label.toLowerCase().indexOf(needle);
		if (at === -1) return [{ text: label, hit: false }];

		return [
			{ text: label.slice(0, at), hit: false },
			{ text: label.slice(at, at + needle.length), hit: true },
			{ text: label.slice(at + needle.length), hit: false }
		].filter((part) => part.text.length > 0);
	}

	/**
	 * Bits marks the active command with `data-selected`; track that element inside the scrolling
	 * list and move one highlight layer to it. A MutationObserver catches selection, filtering and
	 * group changes without rerendering the whole palette.
	 */
	$effect(() => {
		const layer = highlightEl;
		const list = layer?.parentElement;
		if (!list) return;

		const update = () => {
			const selected = list.querySelector<HTMLElement>('[data-selected]');
			if (!selected || selected.offsetParent === null) {
				highlight = { top: 0, height: 0 };
				return;
			}

			highlight = { top: selected.offsetTop, height: selected.offsetHeight };
		};

		update();
		const observer = new MutationObserver(update);
		observer.observe(list, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['data-selected', 'hidden']
		});
		return () => observer.disconnect();
	});

	/**
	 * Clears the query on every close this component performs. Closes bits-ui starts itself
	 * (Escape, overlay) go through `onOpenChange`, and the parent only ever opens the palette.
	 */
	function closePalette() {
		open = false;
		query = '';
	}

	function looksLikeUrl(input: string): boolean {
		const text = input.trim();
		if (!text || /\s/.test(text)) return false;
		if (/^https?:\/\//i.test(text)) return true;
		return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:?#]|$)/i.test(text);
	}

	const urlToSave = $derived.by(() => {
		if (!looksLikeUrl(query)) return null;
		return tryNormalizeUrl(query);
	});

	async function saveTypedUrl(url: string) {
		const result = await saveUrl(url);
		if (!result.ok) {
			toast.error(result.message);
			return;
		}
		toast('Saved to inbox');
		await invalidateAll();
	}

	async function markDone() {
		const item = currentItem.value;
		if (!item) return;

		const result = await triage('done', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast(triageMessage('done', result.changed), result.undoToken);
		setCurrentItem(null);
		await invalidateAll();
	}

	async function togglePin() {
		const item = currentItem.value;
		if (!item) return;

		const result = await triage('pin', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast(triageMessage('pin', result.changed, undefined, result.pinned), result.undoToken);
		setCurrentItem({ ...item, pinned: result.pinned ?? !item.pinned });
		await invalidateAll();
	}

	/**
	 * Opens the existing snooze menu on the current item's list row, so the preset fetch, date
	 * picker and server action are exactly the ones the row uses. The palette closes first so its
	 * dialog focus trap does not fight the menu.
	 */
	async function snoozeCurrent(id: string) {
		await tick();
		const row = document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`);
		row?.querySelector<HTMLElement>('button')?.focus();
		const trigger = document.getElementById(`snooze-${id}`);
		if (!trigger) {
			toast.error('Open this item in the list to snooze it.');
			return;
		}
		trigger.focus();
		trigger.click();
	}

	function openOriginal() {
		const item = currentItem.value;
		if (!item) return;

		try {
			const url = new URL(item.url);
			if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
		} catch {
			return;
		}

		window.open(item.url, '_blank', 'noopener,noreferrer');
	}

	const itemCommands = $derived.by<PaletteCommand[]>(() => {
		const item = currentItem.value;
		if (!item) return [];

		return [
			{
				value: 'Mark done',
				label: 'Mark done',
				icon: 'check',
				kbd: ['E'],
				keywords: ['done', 'complete'],
				run: markDone
			},
			{
				value: 'Snooze',
				label: 'Snooze…',
				icon: 'clock',
				kbd: ['B'],
				keywords: ['later', 'snooze'],
				run: () => snoozeCurrent(item.id)
			},
			{
				value: item.pinned ? 'Unpin item' : 'Pin item',
				label: item.pinned ? 'Unpin' : 'Pin',
				icon: 'pin',
				kbd: ['P'],
				keywords: ['toggle pin'],
				run: togglePin
			},
			{
				value: 'Open original',
				label: 'Open original',
				icon: 'external',
				kbd: ['V'],
				keywords: ['external', 'browser', 'website'],
				run: openOriginal
			}
		];
	});

	const createCommands = $derived.by<PaletteCommand[]>(() => {
		const commands: PaletteCommand[] = [
			{
				value: 'Save an article',
				label: 'Save article…',
				icon: 'plus',
				kbd: ['A'],
				keywords: ['add', 'url', 'save an article'],
				run: onSave
			},
			{
				value: 'Add a feed',
				label: 'Add feed…',
				icon: 'rss',
				kbd: ['⇧', 'A'],
				keywords: ['rss', 'subscribe'],
				run: onAddFeed
			}
		];

		if (urlToSave) {
			const url = urlToSave;
			commands.unshift({
				value: `Save article ${url}`,
				label: 'Save article',
				icon: 'plus',
				kbd: ['↵'],
				keywords: ['url', 'save', url, URL_ROW_KEYWORD],
				detail: url,
				run: () => saveTypedUrl(url)
			});
		}

		return commands;
	});

	const goCommands = $derived.by<PaletteCommand[]>(() => [
		...views.map((view) => ({
			value: `go ${view.label}`,
			label: view.label,
			icon: view.icon,
			kbd: view.kbd,
			keywords: ['go', 'view'],
			run: () => void goto(view.href)
		})),
		{
			value: 'Switch theme',
			label: 'Switch theme',
			icon: 'moon',
			kbd: ['T'],
			keywords: ['toggle theme', 'dark', 'light'],
			run: onToggleTheme
		}
	]);

	const actionCommands = $derived.by<PaletteCommand[]>(() => {
		const commands: PaletteCommand[] = [];

		if (onToggleSidebar) {
			commands.push({
				value: 'Toggle sidebar',
				label: 'Toggle sidebar',
				icon: 'panel-left',
				kbd: ['['],
				keywords: ['collapse', 'expand', 'sidebar'],
				run: onToggleSidebar
			});
		}

		commands.push({
			value: 'Keyboard shortcuts',
			label: 'Keyboard shortcuts',
			icon: 'keyboard',
			kbd: ['?'],
			keywords: ['help', 'keys'],
			run: onHelp
		});

		if (onSignOut) {
			commands.push({
				value: 'Sign out',
				label: 'Sign out',
				icon: 'sign-out',
				kbd: [],
				keywords: ['log out'],
				run: onSignOut
			});
		}

		return commands;
	});

	/** Closes the palette first so the next dialog or page gets focus, not the palette's trigger. */
	async function choose(run: () => void | Promise<void>) {
		closePalette();
		await tick();
		await run();
	}

	onMount(() => registerShortcut('mod+/', () => (open ? closePalette() : (open = true))));
</script>

{#snippet marked(text: string)}
	{#each segments(text) as part, index (index)}
		{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}
	{/each}
{/snippet}

<Dialog.Root
	bind:open
	onOpenChange={(next) => {
		if (!next) query = '';
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-40']} />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-[132px] left-1/2 z-50 w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden p-0 focus:outline-none max-sm:top-16'
			]}
		>
			<Dialog.Title class="sr-only">Command palette</Dialog.Title>
			<Dialog.Description class="sr-only">
				Type to filter, use the arrow keys to move and Enter to run a command.
			</Dialog.Description>

			{#if open}
				<Command.Root label="Command palette" loop filter={filterCommands}>
					{#if chipView || currentFeed || currentItem.value}
						<div class="flex flex-wrap gap-1.5 px-3.5 pt-3">
							{#if currentFeed}
								<span
									class="flex h-[22px] max-w-[360px] items-center gap-1.5 rounded-md bg-kbd px-2 text-sm text-body"
								>
									<FeedIcon
										name={currentFeed.title}
										faviconUrl={currentFeed.faviconUrl}
										size={12}
									/>
									<span class="truncate">{currentFeed.title}</span>
								</span>
							{:else if chipView}
								<span
									class="flex h-[22px] items-center gap-1.5 rounded-md bg-kbd px-2 text-sm text-body"
								>
									<Icon name={chipView.icon} size={12} class="shrink-0" />
									{chipView.label}
								</span>
							{/if}
							{#if currentItem.value}
								<span
									class="flex h-[22px] max-w-[360px] items-center gap-1.5 rounded-md bg-kbd px-2 text-sm text-body"
									data-testid="palette-current-item"
								>
									<FeedIcon
										name={currentItem.value.sourceName ?? hostname(currentItem.value.url)}
										size={12}
									/>
									<span class="truncate">
										{currentItem.value.title || hostname(currentItem.value.url)}
									</span>
								</span>
							{/if}
						</div>
					{/if}

					<label class="flex h-13 items-center border-b border-border px-4">
						<span class="sr-only">Command</span>
						<Command.Input
							bind:value={query}
							autofocus
							class={COMMAND_INPUT_CLASS}
							placeholder="Type a command or search articles…"
						/>
					</label>

					<Command.List
						class="relative max-h-[min(420px,calc(100dvh-260px))] overflow-y-auto px-1.5 pt-1.5 pb-2"
					>
						<div
							bind:this={highlightEl}
							class="pointer-events-none absolute inset-x-1.5 top-0 rounded-lg bg-hover"
							style:height={`${highlight.height}px`}
							style:transform={`translateY(${highlight.top}px)`}
							style:transition={HIGHLIGHT_TRANSITION}
							data-testid="palette-highlight"
							aria-hidden="true"
						></div>
						<Command.Viewport>
							<Command.Empty class="px-2 py-6 text-center text-base text-muted">
								No matching commands.
							</Command.Empty>

							{#if !query.trim() && recentItems.length > 0}
								<Command.Group value="Recent">
									<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Recent</Command.GroupHeading>
									<Command.GroupItems>
										{#each recentItems as recent (recent.id)}
											<Command.Item
												class={COMMAND_ITEM_CLASS}
												value={`recent ${recent.id}`}
												keywords={[recent.title, recent.sourceName ?? '', 'recent']}
												onSelect={() =>
													choose(
														() => void goto(resolve('/(reader)/item/[id]', { id: recent.id }))
													)}
											>
												<FeedIcon name={recent.sourceName ?? recent.title} size={16} />
												<span class="flex-1 truncate">{@render marked(recent.title)}</span>
												{#if recent.sourceName}
													<span class="max-w-64 shrink-0 truncate text-sm text-faint">
														{recent.sourceName}
													</span>
												{/if}
											</Command.Item>
										{/each}
									</Command.GroupItems>
								</Command.Group>
							{/if}

							{#if itemCommands.length > 0}
								<Command.Group value="Item">
									<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Item</Command.GroupHeading>
									<Command.GroupItems>
										{#each itemCommands as command (command.value)}
											<Command.Item
												class={COMMAND_ITEM_CLASS}
												value={command.value}
												keywords={command.keywords}
												onSelect={() => choose(command.run)}
											>
												<Icon
													name={command.icon}
													size={16}
													class="shrink-0 text-muted group-data-selected:text-text"
												/>
												<span class="flex-1 truncate">{@render marked(command.label)}</span>
												<span class="flex shrink-0 gap-1">
													{#each command.kbd as key (key)}
														<kbd class="h-5 min-w-5">{key}</kbd>
													{/each}
												</span>
											</Command.Item>
										{/each}
									</Command.GroupItems>
								</Command.Group>
							{/if}

							<Command.Group value="Create">
								<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Create</Command.GroupHeading>
								<Command.GroupItems>
									{#each createCommands as command (command.value)}
										<Command.Item
											class={COMMAND_ITEM_CLASS}
											value={command.value}
											keywords={command.keywords}
											onSelect={() => choose(command.run)}
										>
											<Icon
												name={command.icon}
												size={16}
												class="shrink-0 text-muted group-data-selected:text-text"
											/>
											<span class="flex-1 truncate">{@render marked(command.label)}</span>
											{#if command.detail}
												<span class="max-w-64 shrink-0 truncate text-sm text-faint">
													{command.detail}
												</span>
											{/if}
											<span class="flex shrink-0 gap-1">
												{#each command.kbd as key (key)}
													<kbd class="h-5 min-w-5">{key}</kbd>
												{/each}
											</span>
										</Command.Item>
									{/each}
								</Command.GroupItems>
							</Command.Group>

							<Command.Group value="Go to">
								<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Go to</Command.GroupHeading>
								<Command.GroupItems>
									{#each goCommands as command (command.value)}
										<Command.Item
											class={COMMAND_ITEM_CLASS}
											value={command.value}
											keywords={command.keywords}
											onSelect={() => choose(command.run)}
										>
											<Icon
												name={command.icon}
												size={16}
												class="shrink-0 text-muted group-data-selected:text-text"
											/>
											<span class="flex-1 truncate">{@render marked(command.label)}</span>
											<span class="flex shrink-0 gap-1">
												{#each command.kbd as key (key)}
													<kbd class="h-5 min-w-5">{key}</kbd>
												{/each}
											</span>
										</Command.Item>
									{/each}
									{#each feeds as feed (feed.id)}
										<Command.Item
											class={COMMAND_ITEM_CLASS}
											value={`feed ${feed.id}`}
											keywords={[feed.title, 'feed']}
											onSelect={() =>
												choose(() => void goto(resolve('/(app)/feeds/[id]', { id: feed.id })))}
										>
											<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={16} />
											<span class="flex-1 truncate">{@render marked(feed.title)}</span>
										</Command.Item>
									{/each}
								</Command.GroupItems>
							</Command.Group>

							{#if actionCommands.length > 0}
								<Command.Group value="Actions">
									<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Actions</Command.GroupHeading>
									<Command.GroupItems>
										{#each actionCommands as command (command.value)}
											<Command.Item
												class={COMMAND_ITEM_CLASS}
												value={command.value}
												keywords={command.keywords}
												onSelect={() => choose(command.run)}
											>
												<Icon
													name={command.icon}
													size={16}
													class="shrink-0 text-muted group-data-selected:text-text"
												/>
												<span class="flex-1 truncate">{@render marked(command.label)}</span>
												<span class="flex shrink-0 gap-1">
													{#each command.kbd as key (key)}
														<kbd class="h-5 min-w-5">{key}</kbd>
													{/each}
												</span>
											</Command.Item>
										{/each}
									</Command.GroupItems>
								</Command.Group>
							{/if}
						</Command.Viewport>
					</Command.List>

					<div
						class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2.5 text-sm text-muted"
					>
						<span>↑↓ to navigate</span>
						<span>↵ to run</span>
						<span>Esc to close</span>
						<span class="ml-auto">Type a URL to save it</span>
					</div>
				</Command.Root>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
