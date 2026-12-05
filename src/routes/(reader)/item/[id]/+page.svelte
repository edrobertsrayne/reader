<script lang="ts">
	import {
		ALERT_CLASS,
		DANGER_BUTTON_CLASS,
		GHOST_BUTTON_CLASS,
		ICON_BUTTON_CLASS,
		MENU_CONTENT_CLASS,
		MENU_ITEM_CLASS,
		OUTLINE_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { readingStyle } from '#lib/reading.ts';
	import { restoreScrollTop, scrollProgress } from '#lib/reading-position.ts';
	import { hasOriginal, hostname, readingTime } from '#lib/format.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { finishReaderRestore, motion, ms, sharedName } from '#lib/motion.svelte.ts';
	import { recordRecentItem } from '#lib/recent-items.ts';
	import { DropdownMenu } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';
	import { setCurrentItem } from '#lib/current-item.svelte.ts';
	import FeedIcon from '#lib/components/FeedIcon.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import {
		MARKED_NEW,
		MARK_NEW,
		MARK_SEEN,
		MOVE_TO_INBOX,
		NEW_LABEL,
		SEEN_LABEL
	} from '#lib/terminology.ts';
	import TypographyPopover from '#lib/components/TypographyPopover.svelte';
	import SnoozeMenu from '#lib/components/SnoozeMenu.svelte';
	import DeleteItemDialog from '#lib/components/DeleteItemDialog.svelte';
	import LinkContextMenu from '#lib/components/LinkContextMenu.svelte';
	import SplitList from '#lib/components/SplitList.svelte';
	import SplitRail from '#lib/components/SplitRail.svelte';
	import { deleteItem, showUndoToast, triage } from '#lib/triage-client.ts';
	import { unsubscribeFromFeed } from '#lib/feed-client.ts';
	import type { Typography } from '#lib/server/db/schema.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const item = $derived(data.item);
	const headings = $derived(data.headings);
	const position = $derived(data.position);
	// A primitive so the article-change effect only reruns when the article really changes, not
	// when invalidateAll() hands back a fresh item object for the same id.
	const itemId = $derived(item.id);
	const failed = $derived(item.extractStatus === 'failed');
	const pending = $derived(item.extractStatus === 'pending');
	const hasContent = $derived(Boolean(item.content));
	// Email items have a `mid:` URI instead of a page, so there is nothing to open.
	const original = $derived(hasOriginal(item.url));
	const tryingHarder = $derived(pending && hasContent);
	// Kept items outlive their feed, so the server sends null once the subscription is gone.
	const feed = $derived(data.feed ?? null);
	const sourceName = $derived(item.sourceName || item.siteName || hostname(item.url));
	const siteHost = $derived(original ? hostname(item.url) : null);
	const faviconUrl = $derived(item.sourceFaviconPng ? `/api/items/${item.id}/favicon` : null);

	let typography = $state<Typography>(untrack(() => data.settings.typography));
	let infoOpen = $state(untrack(() => data.settings.infoOpen));
	let infoSheetOpen = $state(false);
	let deleteOpen = $state(false);
	let isPhone = $state(false);
	let isSplit = $state(false);
	let progress = $state(untrack(() => item.progress));
	const percent = $derived(Math.round(progress * 100));
	let read = $state(untrack(() => Boolean(item.readAt)));
	let activeHeading = $state<string | null>(untrack(() => headings[0]?.id ?? null));
	let scroller = $state<HTMLDivElement | null>(null);
	let restored = $state(false);
	let articleEl = $state<HTMLElement | null>(null);
	let bodyEl = $state<HTMLElement | null>(null);
	let markerEl = $state<HTMLElement | null>(null);
	let leadImg = $state<HTMLImageElement | null>(null);
	let leadLoaded = $state(false);
	let doneBusy = $state(false);
	let doneTick = $state(false);
	let edgeOffset = $state(0);
	let edgeDragging = $state(false);
	let edgePointer: number | null = null;
	let edgeStartX = 0;
	let currentBlock: HTMLElement | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let restoreToken = 0;
	let lastSent = untrack(() => item.progress);

	const RING = 15.71;

	function formatDate(value: Date | string | null | undefined): string {
		if (!value) return '—';
		return new Intl.DateTimeFormat(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		}).format(new Date(value));
	}

	function withoutScheme(value: string): string {
		return value.replace(/^https?:\/\//, '');
	}

	function stateLabel(state: 'inbox' | 'snoozed' | 'done'): string {
		return state === 'inbox' ? 'Inbox' : state === 'snoozed' ? 'Snoozed' : 'Done';
	}

	/** The state glyph from the design system: a ring with the reading progress drawn inside. */
	function ringDash(value: number): string {
		const clamped = Math.min(1, Math.max(0, value));
		return `${(clamped * RING).toFixed(2)} ${RING}`;
	}

	function wordCount(value: number | null): string {
		return value ? value.toLocaleString() : '—';
	}

	/** "2 days ago" for the properties rail, where the inbox's compact "2d" reads as jargon. */
	function relativeAdded(value: Date | string): string {
		const date = value instanceof Date ? value : new Date(value);
		const elapsed = Date.now() - date.getTime();
		const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

		if (elapsed < 60_000) return relative.format(0, 'second');
		if (elapsed < 3_600_000) return relative.format(-Math.round(elapsed / 60_000), 'minute');
		if (elapsed < 86_400_000) return relative.format(-Math.round(elapsed / 3_600_000), 'hour');
		if (elapsed < 7 * 86_400_000) return relative.format(-Math.round(elapsed / 86_400_000), 'day');
		return formatDate(value);
	}

	async function saveSettings(patch: Record<string, unknown>) {
		try {
			await fetch('/api/settings', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(patch)
			});
		} catch {
			// Reading keeps working even if the preference could not be persisted.
		}
	}

	function changeTypography(next: Typography) {
		typography = next;
		void saveSettings({ typography: next });
	}

	async function setRead(next: boolean) {
		read = next;
		try {
			await fetch(`/api/items/${item.id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: next ? 'read' : 'unread' })
			});
			if (!next) toast(MARKED_NEW);
		} catch {
			read = !next;
		}
	}

	function backToInbox() {
		if (document.querySelector('[role="dialog"][data-state="open"]')) return;

		// Name the reader's title and icon so the list row they came from morphs back into place.
		motion.sharedId = item.id;

		const from = page.url.searchParams.get('from');
		const target =
			from && from.startsWith('/') && !from.startsWith('//')
				? from
				: `${resolve('/(app)')}?sel=${item.id}`;

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `from` is a runtime view
		void goto(target, { state: page.state });
	}

	/** Draws the check in the button, then runs the same done-and-next the keyboard uses. */
	async function playDone() {
		if (doneBusy) return;
		doneBusy = true;
		doneTick = true;

		try {
			const hold = ms(180);
			if (hold > 0) await new Promise((resolve) => setTimeout(resolve, hold));
			await markDoneAndNext();
		} finally {
			doneTick = false;
			doneBusy = false;
		}
	}

	// Edge swipe back on phones: the strip captures the pointer, the reader follows the finger.
	function edgeDown(event: PointerEvent) {
		if (edgeDragging || (event.pointerType === 'mouse' && event.button !== 0)) return;
		edgeStartX = event.clientX;
		edgeOffset = 0;
		edgeDragging = true;
		edgePointer = event.pointerId;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function edgeMove(event: PointerEvent) {
		if (!edgeDragging || event.pointerId !== edgePointer) return;
		edgeOffset = Math.max(0, Math.min(window.innerWidth, event.clientX - edgeStartX));
	}

	function edgeUp(event: PointerEvent) {
		if (!edgeDragging || event.pointerId !== edgePointer) return;

		const back = edgeOffset > 110;
		edgeDragging = false;
		edgePointer = null;
		edgeOffset = 0;
		if (back) backToInbox();
	}

	function edgeCancel(event: PointerEvent) {
		if (!edgeDragging || event.pointerId !== edgePointer) return;
		edgeDragging = false;
		edgePointer = null;
		edgeOffset = 0;
	}

	function goToNeighbour(direction: 1 | -1) {
		// The info sheet, delete confirmation and the action menus own the keyboard while open.
		if (
			infoSheetOpen ||
			document.querySelector(
				'[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'
			)
		)
			return;

		const id = direction === 1 ? position?.nextId : position?.prevId;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus the active filter
		if (id) void goto(`${resolve('/(reader)/item/[id]', { id })}${page.url.search}`);
	}

	function openOriginal() {
		if (original) window.open(item.url, '_blank', 'noopener,noreferrer');
	}

	async function unsubscribeItem() {
		if (!feed) return;
		// The item and its feed are gone from the reader, so the undo toast is the only way back.
		await unsubscribeFromFeed(feed, { leave: true });
	}

	async function runTryHarder() {
		try {
			const response = await fetch(`/api/items/${item.id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'try-harder' })
			});
			if (!response.ok) {
				toast.error('Try harder is not available right now.');
				return;
			}
			await invalidateAll();
		} catch {
			toast.error('Could not start Try harder.');
		}
	}

	function toggleInfo() {
		if (isPhone || isSplit) {
			infoSheetOpen = !infoSheetOpen;
			return;
		}
		infoOpen = !infoOpen;
		void saveSettings({ infoOpen });
	}

	/** Closes the transient properties sheet; the docked rail is the only part of this that persists. */
	function closeInfo() {
		if (isPhone || isSplit) {
			infoSheetOpen = false;
			return;
		}
		infoOpen = false;
		void saveSettings({ infoOpen });
	}

	async function markDoneAndNext() {
		// The neighbour and filter come from the list the reader shows, not a separate inbox query.
		const search = page.url.search;
		const nextId = position?.nextId ?? null;
		const result = await triage('done', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast('Moved to Done', result.undoToken);
		infoSheetOpen = false;

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus the active filter
		if (nextId) void goto(`${resolve('/(reader)/item/[id]', { id: nextId })}${search}`);
		else void goto(resolve('/(app)'));
	}

	async function deleteAndNext(): Promise<boolean> {
		const search = page.url.search;
		const nextId = position?.nextId ?? null;
		const result = await deleteItem(item.id);
		if (result === 'failed') return false;

		showUndoToast('Deleted', null);
		infoSheetOpen = false;

		if (nextId) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus the active filter
			void goto(`${resolve('/(reader)/item/[id]', { id: nextId })}${search}`, { replace: true });
		} else {
			void goto(resolve('/(app)'), { replace: true });
		}
		return true;
	}

	async function togglePin() {
		const currentlyPinned = item.pinned;
		const result = await triage('pin', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast(currentlyPinned ? 'Unpinned' : 'Pinned', result.undoToken);
		await invalidateAll();
	}

	async function snoozeItem(at: Date) {
		const result = await triage('snooze', [item.id], at);
		if (!result?.undoToken) return;

		showUndoToast(
			`Snoozed until ${new Intl.DateTimeFormat(undefined, {
				weekday: 'short',
				month: 'short',
				day: 'numeric',
				hour: '2-digit',
				minute: '2-digit'
			}).format(at)}`,
			result.undoToken
		);
		infoSheetOpen = false;
		await invalidateAll();
	}

	async function moveToInbox() {
		const result = await triage('inbox', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast('Moved to Inbox', result.undoToken);
		await invalidateAll();
	}

	function openSnoozeMenu() {
		document.getElementById('reader-snooze')?.click();
	}

	function currentProgress(): number {
		if (!scroller) return 0;
		return scrollProgress(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight);
	}

	function updateActiveHeading() {
		if (!scroller) return;
		const top = scroller.getBoundingClientRect().top + 160;
		let current = headings[0]?.id ?? null;

		for (const heading of headings) {
			const element = document.getElementById(heading.id);
			if (element && element.getBoundingClientRect().top <= top) current = heading.id;
		}

		activeHeading = current;
	}

	async function sendProgress(id: string, keepalive = false) {
		if (Math.abs(progress - lastSent) < 0.01) return;
		lastSent = progress;
		try {
			await fetch(`/api/items/${id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'progress', progress }),
				keepalive
			});
		} catch {
			// Progress is best-effort.
		}
	}

	function onScroll() {
		// The reset and the restore move the scroller before the article is ready; neither is reading.
		if (!restored) return;

		progress = currentProgress();
		updateActiveHeading();

		// The save belongs to this article, so capture its id now rather than at fetch time.
		const id = itemId;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void sendProgress(id), 800);
	}

	/** Resets the per-article state and restores the saved position for the incoming article. */
	function openItem() {
		const savedProgress = item.progress;

		recordRecentItem({
			id: itemId,
			title: item.title || hostname(item.url),
			sourceName
		});

		clearTimeout(saveTimer);
		restored = false;
		progress = lastSent = savedProgress;
		read = Boolean(item.readAt);
		activeHeading = headings[0]?.id ?? null;
		currentBlock = null;
		placeMarker();

		// Never show the previous article's offset while the new layout settles.
		if (scroller) scroller.scrollTop = 0;

		const token = ++restoreToken;
		void tick().then(() => {
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					// A later article change makes this restore stale.
					if (token !== restoreToken) return;
					const restoredTop = scroller
						? restoreScrollTop(savedProgress, scroller.scrollHeight, scroller.clientHeight)
						: 0;
					if (scroller) scroller.scrollTop = restoredTop;
					progress = savedProgress;
					restored = true;
					updateActiveHeading();
					// During view-transition capture the browser resets nested scrollers to zero, so keep
					// the intended offset rather than reading it back from the scroller.
					motion.readerScrollTop = restoredTop;
					finishReaderRestore();
				});
			});
		});
	}

	/** Flushes any pending save to the article being left, never to the incoming one. */
	function leaveItem(id: string) {
		clearTimeout(saveTimer);
		if (restored) void sendProgress(id, true);
	}

	// The command palette's Item group acts on the open article.
	$effect(() => {
		setCurrentItem({
			id: item.id,
			title: item.title || hostname(item.url),
			sourceName: item.sourceName || item.siteName || null,
			url: item.url,
			pinned: item.pinned
		});
		return () => setCurrentItem(null);
	});

	// Runs for the first article and for every later change (`e`, Back/Forward), because the page
	// component is reused: itemId is the only tracked value.
	$effect(() => {
		const id = itemId;
		untrack(() => openItem());
		return () => untrack(() => leaveItem(id));
	});

	// A cached lead image can be complete before its `load` event runs; never leave it blurred.
	$effect(() => {
		void itemId;
		void item.leadImageUrl;
		const image = leadImg;
		leadLoaded = false;
		if (image?.complete) leadLoaded = true;
	});

	const BLOCK_SELECTOR = 'p, li, h2, h3, h4, h5, h6, pre, figure, table';

	/** Leaf-level reading blocks: a block that contains another block is skipped in favour of it. */
	function readingBlocks(): HTMLElement[] {
		if (!articleEl) return [];
		const all = [...articleEl.querySelectorAll<HTMLElement>(`.reader-body :is(${BLOCK_SELECTOR})`)];
		return all
			.filter((block) => block.textContent?.trim() || block.querySelector('img'))
			.filter((block) => !block.querySelector(BLOCK_SELECTOR));
	}

	function placeMarker() {
		if (!articleEl || !markerEl || !currentBlock || !currentBlock.isConnected) {
			if (markerEl) markerEl.style.opacity = '0';
			return;
		}
		const article = articleEl.getBoundingClientRect();
		const block = currentBlock.getBoundingClientRect();
		markerEl.style.top = `${block.top - article.top}px`;
		markerEl.style.height = `${block.height}px`;
		markerEl.style.opacity = '1';
	}

	function stepParagraph(direction: 1 | -1) {
		if (!scroller || !hasContent || failed) return;
		const blocks = readingBlocks();
		if (blocks.length === 0) return;

		const view = scroller.getBoundingClientRect();
		const anchor = Math.max(96, scroller.clientHeight * 0.25);
		const index = currentBlock ? blocks.indexOf(currentBlock) : -1;
		const onScreen =
			index >= 0 &&
			(() => {
				const rect = blocks[index].getBoundingClientRect();
				return rect.bottom > view.top + 52 && rect.top < view.bottom;
			})();

		let next: number;
		if (onScreen) {
			next = Math.min(blocks.length - 1, Math.max(0, index + direction));
		} else {
			// No marker yet, or the reader scrolled away: start from the first block in view.
			const firstVisible = blocks.findIndex(
				(b) => b.getBoundingClientRect().bottom > view.top + 52
			);
			next = firstVisible === -1 ? blocks.length - 1 : firstVisible;
		}

		currentBlock = blocks[next];
		placeMarker();

		const top = currentBlock.getBoundingClientRect().top - view.top + scroller.scrollTop - anchor;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		scroller.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
	}

	function jumpTo(id: string) {
		document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	// Typography or layout changes move paragraphs, so keep the marker attached to its block.
	$effect(() => {
		if (!articleEl) return;
		void typography;
		const observer = new ResizeObserver(() => placeMarker());
		observer.observe(articleEl);
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!pending) return;
		const timer = setInterval(() => void invalidateAll(), 1_500);
		return () => clearInterval(timer);
	});

	onMount(() => {
		const phoneQuery = window.matchMedia('(max-width: 767px)');
		const splitQuery = window.matchMedia('(min-width: 1024px) and (max-width: 1279px)');
		const updateViewport = () => {
			isPhone = phoneQuery.matches;
			isSplit = splitQuery.matches;
		};
		updateViewport();
		phoneQuery.addEventListener('change', updateViewport);
		splitQuery.addEventListener('change', updateViewport);

		const unregister = [
			registerShortcut('u', backToInbox),
			registerShortcut('Escape', backToInbox),
			registerShortcut('shift+u', () => void setRead(false)),
			registerShortcut('v', openOriginal),
			registerShortcut('j', () => goToNeighbour(1)),
			registerShortcut('k', () => goToNeighbour(-1)),
			registerShortcut(']', toggleInfo),
			registerShortcut('e', () => void playDone()),
			registerShortcut('b', openSnoozeMenu),
			registerShortcut('p', () => void togglePin()),
			registerShortcut('ArrowDown', () => stepParagraph(1)),
			registerShortcut(' ', () => stepParagraph(1)),
			registerShortcut('ArrowUp', () => stepParagraph(-1)),
			registerShortcut('shift+ ', () => stepParagraph(-1))
		];

		return () => {
			for (const stop of unregister) stop();
			phoneQuery.removeEventListener('change', updateViewport);
			splitQuery.removeEventListener('change', updateViewport);
		};
	});
</script>

<svelte:head>
	<title>{item.title || 'Reading'} · {APP_NAME}</title>
</svelte:head>

{#snippet doneCheck(size: number)}
	<svg
		width={size}
		height={size}
		viewBox="0 0 14 14"
		class="fx-tick shrink-0"
		data-on={doneTick}
		aria-hidden="true"
	>
		<path
			d="M3 7.5l2.6 2.6L11 4.4"
			fill="none"
			class="stroke-success"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	</svg>
{/snippet}

<div
	class="flex h-dvh overflow-hidden bg-bg text-text xl:bg-frame xl:p-2 split:bg-frame split:py-2.5 split:pr-2.5"
>
	{#if isSplit}
		<SplitRail feeds={data.feeds} />
	{/if}

	<!-- Desktop and tablet frame the reader as one inset panel; the phone uses the full width. -->
	<div
		class="contents xl:flex xl:min-w-0 xl:flex-1 xl:overflow-hidden xl:rounded-lg xl:border xl:border-border xl:bg-bg split:flex split:min-w-0 split:flex-1 split:overflow-hidden split:rounded-lg split:border split:border-border split:bg-bg"
	>
		{#if isSplit}
			<SplitList inbox={data.inbox} currentId={itemId} />
		{/if}

		<main
			class="relative flex min-w-0 flex-1 flex-col"
			style:transform={isPhone && edgeOffset > 0 ? `translateX(${edgeOffset}px)` : null}
			style:transition={isPhone && !edgeDragging ? 'transform var(--d-slow) var(--ease-out)' : null}
		>
			{#if isPhone}
				<header
					class="relative flex h-[52px] shrink-0 items-center gap-0.5 border-b border-border px-1"
				>
					<button
						type="button"
						class="flex h-11 items-center gap-0.5 rounded-full pr-2.5 pl-1.5 text-md text-body hover:bg-hover focus:outline-none focus-visible:bg-hover"
						aria-label="Back to Inbox"
						onclick={backToInbox}
					>
						<Icon name="chevron-left" size={22} />
						Inbox
					</button>
					<span class="flex-1 text-center text-base text-muted tabular-nums">
						{#if position}{position.index} of {position.total}{/if}
					</span>
					{#if hasContent}
						<TypographyPopover {typography} onchange={changeTypography} large />
					{/if}
					<button
						type="button"
						class="grid size-11 place-items-center rounded-full text-body hover:bg-hover focus:outline-none focus-visible:bg-hover"
						aria-label="Toggle info panel"
						aria-pressed={infoSheetOpen}
						onclick={toggleInfo}
					>
						<Icon name="info" size={20} />
					</button>
					<span
						class="pointer-events-none absolute bottom-0 left-0 h-0.5 w-full origin-left bg-accent"
						style:transform={`scaleX(${progress})`}
						style:transition="transform var(--d-base) var(--ease-out)"
						data-testid="reader-progress"
						aria-hidden="true"
					></span>
				</header>
			{:else}
				<header
					class="relative flex h-[52px] shrink-0 items-center gap-1 border-b border-border px-2"
				>
					<button
						type="button"
						class={[ICON_BUTTON_CLASS, 'split:hidden']}
						aria-label="Back to Inbox"
						title="Back to inbox (u)"
						onclick={backToInbox}
					>
						<Icon name="back" size={16} />
					</button>

					<nav
						aria-label="Breadcrumb"
						class="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-base text-muted"
					>
						<a
							href={resolve('/(app)')}
							class="shrink-0 rounded-sm hover:text-text focus:outline-none focus-visible:text-text max-lg:hidden split:hidden"
							onclick={(event) => {
								event.preventDefault();
								backToInbox();
							}}
						>
							Inbox
						</a>
						<span aria-hidden="true" class="shrink-0 max-lg:hidden split:hidden">›</span>
						<span class="flex min-w-0 items-center gap-1.5">
							<FeedIcon name={sourceName} {faviconUrl} size={16} />
							<span class="max-w-[180px] truncate" data-testid="reader-source">{sourceName}</span>
						</span>
						<span aria-hidden="true" class="shrink-0 max-lg:hidden split:hidden">›</span>
						<span class="truncate text-text max-lg:hidden split:hidden">
							{item.title || hostname(item.url)}
						</span>
					</nav>

					{#if position}
						<span class="shrink-0 px-1 text-sm text-muted tabular-nums">
							{position.index} / {position.total}
						</span>
						<div class="flex shrink-0 items-center gap-1">
							<button
								type="button"
								class="grid size-7 place-items-center rounded-md border border-border text-muted hover:text-text focus:outline-none focus-visible:border-accent disabled:opacity-40"
								aria-label="Previous item (k)"
								title="Previous item (k)"
								disabled={!position.prevId}
								onclick={() => goToNeighbour(-1)}
							>
								<Icon name="chevron-up" size={12} />
							</button>
							<button
								type="button"
								class="grid size-7 place-items-center rounded-md border border-border text-muted hover:text-text focus:outline-none focus-visible:border-accent disabled:opacity-40"
								aria-label="Next item (j)"
								title="Next item (j)"
								disabled={!position.nextId}
								onclick={() => goToNeighbour(1)}
							>
								<Icon name="chevron-down" size={12} />
							</button>
						</div>
						<span class="mx-1 h-[18px] w-px shrink-0 bg-border" aria-hidden="true"></span>
					{/if}

					{#if tryingHarder}
						<span class="shrink-0 px-2 text-sm text-muted" data-testid="try-harder-pending">
							Trying harder…
						</span>
					{/if}

					{#if hasContent}
						<TypographyPopover {typography} onchange={changeTypography} />
					{/if}

					<button
						type="button"
						class={ICON_BUTTON_CLASS}
						aria-label="Toggle info panel"
						aria-pressed={isSplit ? infoSheetOpen : infoOpen}
						title="Info panel (])"
						onclick={toggleInfo}
					>
						<Icon name="info" size={16} />
					</button>

					<button
						type="button"
						class={[
							'grid size-8 shrink-0 place-items-center rounded-md hover:bg-hover focus:outline-none focus-visible:bg-hover',
							item.pinned ? 'text-accent' : 'text-muted hover:text-text'
						]}
						aria-label={item.pinned ? 'Unpin' : 'Pin'}
						aria-pressed={item.pinned}
						title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
						data-testid="reader-pin"
						onclick={() => void togglePin()}
					>
						<Icon name="pin" size={16} />
					</button>

					<SnoozeMenu
						id="reader-snooze"
						onselect={(at: Date) => void snoozeItem(at)}
						class={ICON_BUTTON_CLASS}
						ariaLabel="Snooze"
						itemTitle={item.title || hostname(item.url)}
						sourceName={item.sourceName || item.siteName || null}
						title="Snooze (b)"
					>
						<Icon name="clock" size={16} />
					</SnoozeMenu>

					{#if original}
						<button
							type="button"
							class={ICON_BUTTON_CLASS}
							aria-label="Open original"
							title="Open original (v)"
							onclick={openOriginal}
						>
							<Icon name="external" size={16} />
						</button>
					{/if}

					{#if isSplit}
						<button
							type="button"
							class={ICON_BUTTON_CLASS}
							aria-label="Delete"
							title="Delete…"
							data-testid="reader-delete"
							onclick={() => (deleteOpen = true)}
						>
							<Icon name="trash" size={16} />
						</button>
					{/if}

					<button
						type="button"
						class={[OUTLINE_BUTTON_CLASS, 'ml-1 gap-2 pr-1.5']}
						aria-label="Mark done"
						title="Done and next (e)"
						data-testid="reader-done"
						onclick={() => void playDone()}
					>
						{@render doneCheck(14)}
						Mark done
						<kbd>E</kbd>
					</button>
					<span
						class="pointer-events-none absolute bottom-0 left-0 h-0.5 w-full origin-left bg-accent"
						style:transform={`scaleX(${progress})`}
						style:transition="transform var(--d-base) var(--ease-out)"
						data-testid="reader-progress"
						aria-hidden="true"
					></span>
				</header>
			{/if}

			<div
				class="min-h-0 flex-1 overflow-y-auto"
				bind:this={scroller}
				onscroll={onScroll}
				data-testid="reader-scroll"
				style:padding-bottom={isPhone ? 'calc(84px + env(safe-area-inset-bottom))' : undefined}
			>
				{#if failed}
					<div
						class="mx-auto flex min-h-full w-full max-w-[560px] flex-col items-center justify-center px-6 py-24 text-center"
					>
						<p class="text-lg font-semibold">We couldn't extract this article</p>
						<p class="mt-2 max-w-[380px] text-base leading-relaxed text-muted">
							{item.extractError ||
								'The page may be a video, a login wall, or an unsupported format. Your save is safe.'}
						</p>
						<div class="mt-5 flex flex-wrap items-center justify-center gap-2">
							{#if data.tryHarder}
								<button
									type="button"
									data-testid="try-harder"
									class={OUTLINE_BUTTON_CLASS}
									onclick={runTryHarder}
								>
									<Icon name="wand" size={14} />
									Try harder
								</button>
							{/if}
							{#if original}
								<a
									href={item.url}
									target="_blank"
									rel="noopener noreferrer external"
									class={OUTLINE_BUTTON_CLASS}
								>
									<Icon name="external" size={14} />
									Open original
								</a>
							{/if}
						</div>
					</div>
				{:else if !item.content}
					<div class="reader-prose" aria-busy="true" data-testid="reader-extracting">
						<h1 class="sr-only">Extracting this article…</h1>
						<p class="sr-only">
							It will appear here as soon as the page has been read and cleaned up.
						</p>
						<div aria-hidden="true">
							<div class="fx-skel h-7 w-2/3"></div>
							<div class="fx-skel mt-4 h-4 w-1/3"></div>
							<div class="mt-10 grid gap-3">
								<div class="fx-skel h-4 w-full"></div>
								<div class="fx-skel h-4 w-full"></div>
								<div class="fx-skel h-4 w-5/6"></div>
							</div>
							<div class="mt-7 grid gap-3">
								<div class="fx-skel h-4 w-full"></div>
								<div class="fx-skel h-4 w-11/12"></div>
								<div class="fx-skel h-4 w-4/5"></div>
							</div>
							<div class="mt-7 grid gap-3">
								<div class="fx-skel h-4 w-full"></div>
								<div class="fx-skel h-4 w-3/4"></div>
							</div>
						</div>
						{#if original}
							<a
								href={item.url}
								target="_blank"
								rel="noopener noreferrer external"
								class={[OUTLINE_BUTTON_CLASS, 'mt-8 font-sans']}
							>
								<Icon name="external" size={14} />
								Open original
							</a>
						{/if}
					</div>
				{:else}
					<article
						class="reader-prose"
						style={readingStyle(typography)}
						bind:this={articleEl}
						in:fade={{ duration: ms(280) }}
					>
						<div class="reader-marker" bind:this={markerEl} aria-hidden="true"></div>
						<header class="reader-head">
							<p class="reader-kicker">
								<span
									class="reader-kicker-icon"
									style:view-transition-name={sharedName(item.id, 'icon')}
								>
									<FeedIcon name={sourceName} {faviconUrl} size={16} />
								</span>
								<span>{sourceName}</span>
								{#if isPhone}
									{#if item.wordCount}
										<span aria-hidden="true">·</span>
										<span>{readingTime(item.wordCount)}</span>
									{/if}
								{:else if siteHost && siteHost !== sourceName}
									<span aria-hidden="true">·</span>
									<span>{siteHost}</span>
								{/if}
							</p>
							<h1 style:view-transition-name={sharedName(item.id, 'title')}>{item.title}</h1>
							<p class="reader-byline">
								{#if item.author}<span>{item.author}</span>{/if}
								{#if item.author && (item.publishedAt || (!isPhone && item.wordCount))}
									<span aria-hidden="true">·</span>
								{/if}
								{#if item.publishedAt}<span>{formatDate(item.publishedAt)}</span>{/if}
								{#if !isPhone && item.wordCount}
									{#if item.publishedAt}<span aria-hidden="true">·</span>{/if}
									<span>{readingTime(item.wordCount)} read</span>
								{/if}
							</p>
							{#if item.leadImageUrl}
								<div class="reader-lead-frame bg-soft">
									<img
										bind:this={leadImg}
										class="reader-lead fx-img"
										src={item.leadImageUrl}
										alt=""
										referrerpolicy="no-referrer"
										loading="lazy"
										decoding="async"
										data-loaded={leadLoaded}
										onload={() => (leadLoaded = true)}
										onerror={() => (leadLoaded = true)}
									/>
								</div>
							{/if}
						</header>

						<div class="reader-body" bind:this={bodyEl}>
							<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized by extract() before storage -->
							{@html item.content.html}
						</div>

						<p class="reader-fin" aria-hidden="true">❦</p>

						<div class="reader-done">
							<button
								type="button"
								class={[OUTLINE_BUTTON_CLASS, 'gap-2 font-sans']}
								data-testid="reader-done-bottom"
								onclick={() => void playDone()}
							>
								{@render doneCheck(15)}
								Mark done
								<kbd>e</kbd>
							</button>
						</div>
					</article>

					<LinkContextMenu container={bodyEl} baseUrl={item.url} />
				{/if}
			</div>

			{#if isPhone}
				<nav
					aria-label="Item actions"
					class="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-frame px-2 pt-1.5"
					style:padding-bottom="max(0.375rem, env(safe-area-inset-bottom))"
				>
					<button
						type="button"
						class="flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-sm font-medium text-body"
						data-testid="reader-done"
						onclick={() => void playDone()}
					>
						{@render doneCheck(22)}
						Done
					</button>
					<SnoozeMenu
						id="reader-snooze"
						onselect={(at: Date) => void snoozeItem(at)}
						class="flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-sm font-medium text-body"
						ariaLabel="Snooze"
						itemTitle={item.title || hostname(item.url)}
						sourceName={item.sourceName || item.siteName || null}
						title="Snooze (b)"
					>
						<Icon name="clock" size={22} />
						Snooze
					</SnoozeMenu>
					<button
						type="button"
						class={[
							'flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-sm font-medium',
							item.pinned ? 'text-accent' : 'text-body'
						]}
						aria-pressed={item.pinned}
						title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
						data-testid="reader-pin"
						onclick={() => void togglePin()}
					>
						<Icon name="pin" size={22} />
						{item.pinned ? 'Pinned' : 'Pin'}
					</button>
					{#if original}
						<button
							type="button"
							class="flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-sm font-medium text-body"
							onclick={openOriginal}
						>
							<Icon name="external" size={22} />
							Original
						</button>
					{/if}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							class="flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-sm font-medium text-body"
							aria-label="More actions"
							title="More actions"
						>
							<Icon name="ellipsis" size={22} />
							More
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content
								align="end"
								sideOffset={8}
								class={[MENU_CONTENT_CLASS, 'w-[232px]']}
							>
								<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void setRead(!read)}>
									<Icon name="check" size={14} class="text-muted" />
									{read ? MARK_NEW : MARK_SEEN}
									<kbd class="ml-auto">⇧U</kbd>
								</DropdownMenu.Item>
								{#if item.state === 'done'}
									<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void moveToInbox()}>
										<Icon name="inbox" size={14} class="text-muted" />
										{MOVE_TO_INBOX}
									</DropdownMenu.Item>
								{/if}
								{#if feed}
									<DropdownMenu.Item
										class={MENU_ITEM_CLASS}
										data-testid="unsubscribe"
										onSelect={() => void unsubscribeItem()}
									>
										<Icon name="rss" size={14} class="text-muted" />
										Unsubscribe
									</DropdownMenu.Item>
								{/if}
								{#if hasContent && data.tryHarder && original}
									<DropdownMenu.Item
										class={MENU_ITEM_CLASS}
										disabled={pending}
										onSelect={() => void runTryHarder()}
									>
										<Icon name="wand" size={14} class="text-muted" />
										{pending ? 'Trying harder…' : 'Try harder'}
									</DropdownMenu.Item>
								{/if}
								<DropdownMenu.Separator class="my-1 h-px bg-border" />
								<DropdownMenu.Item
									class={[MENU_ITEM_CLASS, 'text-danger data-highlighted:bg-danger/5']}
									data-testid="reader-delete"
									onSelect={() => (deleteOpen = true)}
								>
									<Icon name="trash" size={14} />
									Delete…
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				</nav>
			{/if}

			{#if isPhone}
				<!-- Edge swipe back: drag from the left edge and the reader follows the finger. -->
				<div
					class="absolute inset-y-0 left-0 z-20 w-5 touch-none"
					role="presentation"
					onpointerdown={edgeDown}
					onpointermove={edgeMove}
					onpointerup={edgeUp}
					onpointercancel={edgeCancel}
					onlostpointercapture={edgeCancel}
				></div>
			{/if}
		</main>

		{#if !isPhone && !isSplit}
			<aside
				class={[
					'mt-[52px] flex shrink-0 flex-col overflow-hidden border-l border-border bg-bg transition-[width] duration-200 max-md:hidden split:hidden',
					infoOpen ? 'w-[280px]' : 'w-0 border-l-0'
				]}
				data-testid="info-panel"
				aria-label="Item details"
			>
				<div class="h-full w-[280px] overflow-y-auto">
					{@render propertiesPanel(false)}
				</div>
			</aside>
		{/if}

		{#if (isPhone || isSplit) && infoSheetOpen}
			<button
				type="button"
				class={[OVERLAY_CLASS, 'z-40']}
				aria-label="Dismiss item details"
				onclick={closeInfo}
				transition:fade={{ duration: ms(180) }}
			></button>
			<aside
				class="fx-sheet fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-xl border border-border bg-bg"
				style:padding-bottom="env(safe-area-inset-bottom)"
				data-testid="info-panel"
				aria-label="Item details"
				transition:fly={{ y: 24, duration: ms(280) }}
			>
				<div class="mx-auto mt-2 h-1 w-9 rounded-full bg-border" aria-hidden="true"></div>
				{@render propertiesPanel(true)}
			</aside>
		{/if}
	</div>

	<DeleteItemDialog
		bind:open={deleteOpen}
		title={item.title || hostname(item.url)}
		onconfirm={deleteAndNext}
	/>
</div>

{#snippet propertiesPanel(withClose: boolean)}
	<div class="flex min-h-full flex-col p-4 pb-5">
		{#if withClose}
			<div class="mb-1.5 flex items-center justify-between">
				<h2 class="px-2 section-label">Properties</h2>
				<button
					type="button"
					class={ICON_BUTTON_CLASS}
					aria-label="Close info panel"
					onclick={closeInfo}
				>
					<Icon name="close" size={16} />
				</button>
			</div>
		{:else}
			<h2 class="mb-1.5 px-2 section-label">Properties</h2>
		{/if}

		<dl class="grid grid-cols-[76px_minmax(0,1fr)] gap-y-0.5">
			<dt class="flex h-[30px] items-center pl-2 text-muted">State</dt>
			<dd class="flex h-[30px] min-w-0 items-center gap-2 px-2 text-body">
				<svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" class="shrink-0">
					<circle cx="7" cy="7" r="6" fill="none" stroke="var(--accent)" stroke-width="1.5" />
					<circle
						cx="7"
						cy="7"
						r="2.5"
						fill="none"
						stroke="var(--accent)"
						stroke-width="5"
						stroke-dasharray={ringDash(progress)}
						transform="rotate(-90 7 7)"
						style:transition="stroke-dasharray var(--d-base) var(--ease-out)"
					/>
				</svg>
				<span class="truncate">{stateLabel(item.state)} · {percent}% read</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Source</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate">{sourceName}</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Author</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate">{item.author || '—'}</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Published</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate">{item.publishedAt ? formatDate(item.publishedAt) : '—'}</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Added</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate">{relativeAdded(item.savedAt ?? item.enteredInboxAt)}</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Length</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate">
					{item.wordCount
						? `${readingTime(item.wordCount)} · ${wordCount(item.wordCount)} words`
						: '—'}
				</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Progress</dt>
			<dd class="flex h-[30px] min-w-0 items-center gap-2 px-2 text-body">
				<span class="h-1 max-w-[120px] min-w-0 flex-1 overflow-hidden rounded-sm bg-soft">
					<span
						class="block h-full bg-accent"
						style:width={`${progress * 100}%`}
						style:transition="width var(--d-base) var(--ease-out)"
					></span>
				</span>
				<span class="shrink-0 tabular-nums" aria-label="Reading progress">{percent}%</span>
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Status</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				{read ? SEEN_LABEL : NEW_LABEL}
			</dd>

			<dt class="flex h-[30px] items-center pl-2 text-muted">Extractor</dt>
			<dd class="flex h-[30px] min-w-0 items-center px-2 text-body">
				<span class="truncate" title={item.content?.extractor ?? undefined}>
					{item.content?.extractor ?? '—'}
				</span>
			</dd>
		</dl>

		{#if original}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external original URL -->
			<a
				href={item.url}
				target="_blank"
				rel="noopener noreferrer external"
				class="mt-1.5 flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-base text-muted hover:bg-hover hover:text-text"
			>
				<Icon name="external" size={14} />
				<span class="truncate">{withoutScheme(item.url)}</span>
			</a>
		{/if}

		{#if item.extractError && item.extractStatus === 'ok'}
			<p class={[ALERT_CLASS, 'mt-3']} role="alert">{item.extractError}</p>
		{/if}

		{#if headings.length > 0}
			<div class="my-4 h-px bg-border"></div>
			<h2 class="mb-1.5 px-2 section-label">Contents</h2>
			<ol class="grid gap-0.5">
				{#each headings as heading (heading.id)}
					<li>
						<button
							type="button"
							class={[
								'flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-base',
								activeHeading === heading.id
									? 'bg-hover font-medium text-text'
									: 'text-muted hover:text-text'
							]}
							onclick={() => jumpTo(heading.id)}
						>
							<span
								class={[
									'h-3.5 w-0.5 shrink-0 rounded-full',
									activeHeading === heading.id ? 'bg-accent' : 'bg-transparent'
								]}
								aria-hidden="true"
							></span>
							<span class="truncate">{heading.text}</span>
						</button>
					</li>
				{/each}
			</ol>
		{/if}

		<div class="mt-3 grid gap-1.5">
			{#if original}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external original URL -->
				<a
					href={item.url}
					target="_blank"
					rel="noopener noreferrer external"
					class={[GHOST_BUTTON_CLASS, 'w-full justify-start']}
				>
					<Icon name="external" size={14} />
					Open original
					<kbd class="ml-auto">v</kbd>
				</a>
			{/if}
			{#if item.state === 'done'}
				<button
					type="button"
					class={[GHOST_BUTTON_CLASS, 'w-full justify-start']}
					onclick={() => void moveToInbox()}
				>
					<Icon name="inbox" size={14} />
					{MOVE_TO_INBOX}
				</button>
			{/if}
			<button
				type="button"
				class={[GHOST_BUTTON_CLASS, 'w-full justify-start']}
				onclick={() => void setRead(!read)}
			>
				{read ? MARK_NEW : MARK_SEEN}
				<kbd class="ml-auto">⇧U</kbd>
			</button>
			{#if feed}
				<button
					type="button"
					class={[GHOST_BUTTON_CLASS, 'w-full justify-start']}
					data-testid="unsubscribe"
					onclick={() => void unsubscribeItem()}
				>
					Unsubscribe
				</button>
			{/if}
			{#if hasContent && data.tryHarder && original}
				<button
					type="button"
					class={[GHOST_BUTTON_CLASS, 'w-full justify-start']}
					disabled={pending}
					onclick={runTryHarder}
				>
					<Icon name="wand" size={14} />
					{pending ? 'Trying harder…' : 'Try harder'}
				</button>
			{/if}
			<button
				type="button"
				class={[DANGER_BUTTON_CLASS, 'w-full justify-start']}
				data-testid="reader-delete"
				onclick={() => (deleteOpen = true)}
			>
				<Icon name="trash" size={14} />
				Delete…
			</button>
		</div>
		<div class="mt-4 mb-4 h-px bg-border"></div>
		<div class="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-2 px-2 text-sm text-muted">
			<span>Next</span>
			<kbd>J</kbd>
			<span class="ml-2">Info rail</span>
			<kbd>]</kbd>
			<span class="ml-2">Back</span>
			<kbd>Esc</kbd>
		</div>
	</div>
{/snippet}
