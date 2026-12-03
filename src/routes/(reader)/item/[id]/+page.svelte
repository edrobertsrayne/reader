<script lang="ts">
	import {
		ALERT_CLASS,
		GHOST_BUTTON_CLASS,
		ICON_BUTTON_CLASS,
		OUTLINE_BUTTON_CLASS,
		SEGMENT_CLASS
	} from '#lib/ui.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { readingStyle } from '#lib/reading.ts';
	import { restoreScrollTop, scrollProgress } from '#lib/reading-position.ts';
	import { hasOriginal, hostname, readingTime, relativeTime } from '#lib/format.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import { MARKED_NEW, MARK_NEW, MARK_SEEN, NEW_LABEL, SEEN_LABEL } from '#lib/terminology.ts';
	import TypographyPopover from '#lib/components/TypographyPopover.svelte';
	import SnoozeMenu from '#lib/components/SnoozeMenu.svelte';
	import DeleteItemDialog from '#lib/components/DeleteItemDialog.svelte';
	import LinkContextMenu from '#lib/components/LinkContextMenu.svelte';
	import SplitList from '#lib/components/SplitList.svelte';
	import SplitRail from '#lib/components/SplitRail.svelte';
	import { deleteItem, nextInboxItem, showUndoToast, triage } from '#lib/triage-client.ts';
	import { unsubscribeFromFeed } from '#lib/feed-client.ts';
	import type { Typography } from '#lib/server/db/schema.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const item = $derived(data.item);
	const headings = $derived(data.headings);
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

	let typography = $state<Typography>(untrack(() => data.settings.typography));
	let sidebarOpen = $state(false);
	let infoOpen = $state(untrack(() => data.settings.infoOpen));
	let infoSheetOpen = $state(false);
	let deleteOpen = $state(false);
	let isPhone = $state(false);
	let isSplit = $state(false);
	let tab = $state<'contents' | 'info' | null>(null);
	let progress = $state(untrack(() => item.progress));
	let read = $state(untrack(() => Boolean(item.readAt)));
	let activeHeading = $state<string | null>(untrack(() => headings[0]?.id ?? null));
	let scroller = $state<HTMLDivElement | null>(null);
	let scrollbarWidth = $state(0);
	let restored = $state(false);
	let articleEl = $state<HTMLElement | null>(null);
	let bodyEl = $state<HTMLElement | null>(null);
	let markerEl = $state<HTMLElement | null>(null);
	let currentBlock: HTMLElement | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let restoreToken = 0;
	let lastSent = untrack(() => item.progress);

	const activeTab = $derived(tab ?? (headings.length >= 3 ? 'contents' : 'info'));
	const infoVisible = $derived(isPhone ? infoSheetOpen : infoOpen);

	// The header overlays the scroller, so keep it clear of the scrollbar.
	$effect(() => {
		const el = scroller;
		if (!el) return;
		const measure = () => (scrollbarWidth = el.offsetWidth - el.clientWidth);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		if (el.firstElementChild) observer.observe(el.firstElementChild);
		return () => observer.disconnect();
	});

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

		const from = page.url.searchParams.get('from');
		const target =
			from && from.startsWith('/') && !from.startsWith('//')
				? from
				: `${resolve('/(app)')}?sel=${item.id}`;

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `from` is a runtime view
		void goto(target, { state: page.state });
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
		if (isPhone) {
			infoSheetOpen = !infoSheetOpen;
			return;
		}
		infoOpen = !infoOpen;
		void saveSettings({ infoOpen });
	}

	async function markDoneAndNext() {
		const result = await triage('done', [item.id]);
		if (!result?.undoToken) return;

		showUndoToast('Moved to Done', result.undoToken);
		infoSheetOpen = false;
		sidebarOpen = false;

		const next = await nextInboxItem(item.id);
		if (next) void goto(resolve('/(reader)/item/[id]', { id: next.id }));
		else void goto(resolve('/(app)'));
	}

	async function deleteAndNext(): Promise<boolean> {
		// The server needs the row to find the following item, so ask before deleting it.
		const next = await nextInboxItem(item.id);
		const result = await deleteItem(item.id);
		if (result === 'failed') return false;

		showUndoToast('Deleted', null);
		infoSheetOpen = false;
		sidebarOpen = false;

		if (next && next.id !== item.id) {
			void goto(resolve('/(reader)/item/[id]', { id: next.id }), { replace: true });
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
					if (scroller) {
						scroller.scrollTop = restoreScrollTop(
							savedProgress,
							scroller.scrollHeight,
							scroller.clientHeight
						);
					}
					progress = savedProgress;
					restored = true;
					updateActiveHeading();
				});
			});
		});
	}

	/** Flushes any pending save to the article being left, never to the incoming one. */
	function leaveItem(id: string) {
		clearTimeout(saveTimer);
		if (restored) void sendProgress(id, true);
	}

	// Runs for the first article and for every later change (`e`, Back/Forward), because the page
	// component is reused: itemId is the only tracked value.
	$effect(() => {
		const id = itemId;
		untrack(() => openItem());
		return () => untrack(() => leaveItem(id));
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
			registerShortcut('[', () => (sidebarOpen = !sidebarOpen)),
			registerShortcut(']', toggleInfo),
			registerShortcut('e', () => void markDoneAndNext()),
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

<div class="flex h-dvh overflow-hidden bg-bg text-text split:bg-frame split:py-2.5 split:pr-2.5">
	{#if isSplit}
		<SplitRail feeds={data.feeds} />
	{/if}

	<!-- Tablet landscape frames the list and the article as one panel; elsewhere it adds no box. -->
	<div
		class="contents split:flex split:min-w-0 split:flex-1 split:overflow-hidden split:rounded-lg split:border split:border-border split:bg-bg"
	>
		{#if isSplit}
			<SplitList inbox={data.inbox} currentId={itemId} />
		{/if}

		{#if isPhone && sidebarOpen}
			<button
				type="button"
				class="fixed inset-0 z-20 bg-overlay md:hidden"
				aria-label="Close sidebar"
				onclick={() => (sidebarOpen = false)}
			></button>
		{/if}

		<aside
			class={[
				'flex shrink-0 flex-col border-r border-border bg-side transition-[width] duration-200 split:hidden',
				sidebarOpen
					? 'w-[220px] max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30'
					: 'w-14 max-md:hidden'
			]}
		>
			<div class="flex h-[52px] items-center gap-2 px-2">
				<button
					type="button"
					class={ICON_BUTTON_CLASS}
					aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
					title="Sidebar ([)"
					onclick={() => (sidebarOpen = !sidebarOpen)}
				>
					<Logo />
				</button>
				{#if sidebarOpen}
					<span class="flex-1 truncate text-base font-semibold tracking-tight">{APP_NAME}</span>
					<Icon name="panel-left" size={16} class="text-muted" />
				{/if}
			</div>

			<nav class="px-2">
				<a
					href={resolve('/(app)')}
					class={[
						'flex h-8 items-center gap-2 rounded-md text-base text-muted hover:bg-hover hover:text-text',
						sidebarOpen ? 'px-2' : 'justify-center'
					]}
					title="Back to inbox (u)"
					onclick={(event) => {
						event.preventDefault();
						backToInbox();
					}}
				>
					<Icon name="inbox" size={16} class="shrink-0" />
					{#if sidebarOpen}<span class="flex-1">Inbox</span>{/if}
				</a>
			</nav>
		</aside>

		<main class="relative flex min-w-0 flex-1 flex-col">
			<div
				class="pointer-events-none absolute top-0 left-0 z-20 h-0.5 bg-accent"
				style:width={`${progress * 100}%`}
				data-testid="reader-progress"
				aria-hidden="true"
			></div>

			<header
				class="absolute inset-x-0 top-0 z-10 flex h-[52px] items-center gap-1 px-2"
				style:right={`${scrollbarWidth}px`}
			>
				<button
					type="button"
					class={[GHOST_BUTTON_CLASS, 'split:hidden']}
					title="Back to inbox (u)"
					onclick={backToInbox}
				>
					<Icon name="back" size={16} />
					<span class="hidden sm:inline">Inbox</span>
				</button>

				<button
					type="button"
					class={[ICON_BUTTON_CLASS, 'split:hidden']}
					aria-label="Toggle sidebar"
					title="Sidebar ([)"
					onclick={() => (sidebarOpen = !sidebarOpen)}
				>
					<Icon name="panel-left" size={16} />
				</button>

				<span
					class="hidden truncate px-2 text-base text-muted split:block"
					data-testid="reader-source"
				>
					{item.sourceName || item.siteName || hostname(item.url)}
				</span>

				<span class="flex-1"></span>

				<div class="flex items-center gap-0.5">
					<button
						type="button"
						class={[
							ICON_BUTTON_CLASS,
							'split:flex split:w-auto split:items-center split:gap-1.5 split:border split:border-border split:px-3 split:font-medium split:text-text split:hover:border-muted'
						]}
						aria-label="Mark done"
						title="Done and next (e)"
						data-testid="reader-done"
						onclick={() => void markDoneAndNext()}
					>
						<Icon name="check" size={16} />
						<span class="hidden split:inline">Mark done</span>
					</button>

					<SnoozeMenu
						id="reader-snooze"
						onselect={(at: Date) => void snoozeItem(at)}
						class={ICON_BUTTON_CLASS}
						ariaLabel="Snooze"
						title="Snooze (b)"
					>
						<Icon name="clock" size={16} />
					</SnoozeMenu>

					<button
						type="button"
						class={[ICON_BUTTON_CLASS, item.pinned && 'bg-hover text-accent']}
						aria-label={item.pinned ? 'Unpin' : 'Pin'}
						aria-pressed={item.pinned}
						title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
						data-testid="reader-pin"
						onclick={() => void togglePin()}
					>
						<Icon name="pin" size={16} />
					</button>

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
				</div>

				<span
					class="hidden px-2 text-sm text-faint tabular-nums sm:inline"
					aria-label="Reading progress"
				>
					{Math.round(progress * 100)}%
				</span>

				{#if tryingHarder}
					<span class="px-2 text-sm text-muted" data-testid="try-harder-pending">
						Trying harder…
					</span>
				{/if}

				{#if hasContent}
					<TypographyPopover {typography} onchange={changeTypography} />
				{/if}

				<button
					type="button"
					class={[ICON_BUTTON_CLASS, infoOpen && 'bg-hover text-text']}
					aria-label="Toggle info panel"
					aria-pressed={infoOpen}
					title="Info panel (])"
					onclick={toggleInfo}
				>
					<Icon name="info" size={16} />
				</button>
			</header>

			<div
				class="min-h-0 flex-1 overflow-y-auto"
				bind:this={scroller}
				onscroll={onScroll}
				data-testid="reader-scroll"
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
							<a
								href={item.url}
								target="_blank"
								rel="noopener noreferrer external"
								class={OUTLINE_BUTTON_CLASS}
							>
								<Icon name="external" size={14} />
								Open original
							</a>
						</div>
					</div>
				{:else if !item.content}
					<div
						class="mx-auto flex min-h-full w-full max-w-[560px] flex-col items-center justify-center px-6 py-24 text-center"
					>
						<p class="text-lg font-semibold">Extracting this article…</p>
						<p class="mt-2 max-w-[380px] text-base leading-relaxed text-muted">
							It will appear here as soon as the page has been read and cleaned up.
						</p>
						<a
							href={item.url}
							target="_blank"
							rel="noopener noreferrer external"
							class={[OUTLINE_BUTTON_CLASS, 'mt-5']}
						>
							<Icon name="external" size={14} />
							Open original
						</a>
					</div>
				{:else}
					<article class="reader-prose" style={readingStyle(typography)} bind:this={articleEl}>
						<div class="reader-marker" bind:this={markerEl} aria-hidden="true"></div>
						<header class="reader-head">
							<p class="reader-kicker">{item.sourceName || item.siteName || hostname(item.url)}</p>
							<h1>{item.title}</h1>
							<p class="reader-byline">
								{#if item.author}By {item.author} ·
								{/if}
								{#if item.publishedAt}{formatDate(item.publishedAt)} ·
								{/if}
								{readingTime(item.wordCount)} read
							</p>
							{#if item.leadImageUrl}
								<img
									class="reader-lead"
									src={item.leadImageUrl}
									alt=""
									referrerpolicy="no-referrer"
									loading="lazy"
									decoding="async"
								/>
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
								class="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-bg px-4 text-[13px] font-medium text-text hover:border-muted focus:outline-none"
								data-testid="reader-done-bottom"
								onclick={() => void markDoneAndNext()}
							>
								<Icon name="check" size={15} />
								Mark done
								<kbd>e</kbd>
							</button>
						</div>
					</article>

					<LinkContextMenu container={bodyEl} baseUrl={item.url} />
				{/if}
			</div>
		</main>

		{#if isPhone && infoSheetOpen}
			<button
				type="button"
				class="fixed inset-0 z-20 bg-overlay md:hidden"
				aria-label="Close info panel"
				onclick={() => (infoSheetOpen = false)}
			></button>
		{/if}

		<aside
			class={[
				'shrink-0 overflow-hidden bg-side transition-[width] duration-200',
				infoVisible
					? 'w-[280px] border-l border-border max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:h-[62dvh] max-md:w-full max-md:rounded-t-lg max-md:border-t max-md:border-l-0'
					: 'w-0 border-l-0 max-md:hidden'
			]}
			data-testid="info-panel"
		>
			<div class="flex h-full w-[280px] flex-col p-3.5 max-md:w-full">
				<div class="mb-2 flex items-center justify-between md:hidden">
					<span class="text-base font-medium text-text">Info</span>
					<button
						type="button"
						class={ICON_BUTTON_CLASS}
						aria-label="Close info panel"
						onclick={() => (infoSheetOpen = false)}
					>
						<Icon name="close" size={16} />
					</button>
				</div>

				{#if item.state === 'done'}
					<button
						type="button"
						class={[OUTLINE_BUTTON_CLASS, 'mb-2 w-full']}
						onclick={() => void moveToInbox()}
					>
						<Icon name="inbox" size={14} />
						Move to inbox
					</button>
				{/if}

				<div class="grid gap-1.5">
					{#if original}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external original URL -->
						<a
							href={item.url}
							target="_blank"
							rel="noopener noreferrer external"
							class={OUTLINE_BUTTON_CLASS}
						>
							Open original
							<kbd class="ml-auto">v</kbd>
						</a>
					{/if}
					<button type="button" class={OUTLINE_BUTTON_CLASS} onclick={() => void setRead(!read)}>
						{read ? MARK_NEW : MARK_SEEN}
						<kbd class="ml-auto">⇧u</kbd>
					</button>
					{#if feed}
						<button
							type="button"
							class={OUTLINE_BUTTON_CLASS}
							data-testid="unsubscribe"
							onclick={() => void unsubscribeItem()}
						>
							Unsubscribe
						</button>
					{/if}
				</div>

				{#if hasContent && data.tryHarder && original}
					<button
						type="button"
						class={[OUTLINE_BUTTON_CLASS, 'mt-1.5 w-full']}
						disabled={pending}
						onclick={runTryHarder}
					>
						<Icon name="wand" size={14} />
						{pending ? 'Trying harder…' : 'Try harder'}
					</button>
				{/if}

				{#if hasContent}
					<div class="mx-0.5 my-4">
						<div class="mb-1.5 flex justify-between text-sm text-muted tabular-nums">
							<span>Reading progress</span>
							<span>{Math.round(progress * 100)}%</span>
						</div>
						<span class="block h-1 rounded-sm bg-border">
							<span class="block h-full rounded-sm bg-accent" style:width={`${progress * 100}%`}
							></span>
						</span>
					</div>
				{/if}

				{#if item.extractError && item.extractStatus === 'ok'}
					<p class={[ALERT_CLASS, 'mb-3']} role="alert">
						{item.extractError}
					</p>
				{/if}

				<div class="mb-3 flex rounded-lg bg-kbd p-0.5" role="tablist" aria-label="Article details">
					{#if headings.length > 0}
						<button
							type="button"
							role="tab"
							aria-selected={activeTab === 'contents'}
							class={[
								SEGMENT_CLASS,
								activeTab === 'contents' ? 'bg-bg text-text shadow-sm' : 'text-muted'
							]}
							onclick={() => (tab = 'contents')}
						>
							<Icon name="list" size={14} />
							Contents
						</button>
					{/if}
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === 'info'}
						class={[
							SEGMENT_CLASS,
							activeTab === 'info' ? 'bg-bg text-text shadow-sm' : 'text-muted'
						]}
						onclick={() => (tab = 'info')}
					>
						<Icon name="info" size={14} />
						Info
					</button>
				</div>

				<div class="min-h-0 flex-1 overflow-y-auto">
					{#if activeTab === 'contents' && headings.length > 0}
						<ol class="space-y-0.5">
							{#each headings as heading (heading.id)}
								<li>
									<button
										type="button"
										class={[
											'w-full border-l-2 py-[7px] pr-2 text-left text-base',
											heading.level === 3 ? 'pl-6' : 'pl-2.5',
											activeHeading === heading.id
												? 'border-accent font-medium text-text'
												: 'border-border text-muted hover:text-text'
										]}
										onclick={() => jumpTo(heading.id)}
									>
										{heading.text}
									</button>
								</li>
							{/each}
						</ol>
					{:else}
						<dl class="grid grid-cols-[76px_1fr] gap-x-2 gap-y-2.5 px-0.5 text-base">
							<dt class="text-faint">Source</dt>
							<dd class="break-words text-text">
								{item.sourceName || item.siteName || hostname(item.url)}
							</dd>
							<dt class="text-faint">Author</dt>
							<dd class="break-words text-text">{item.author || '—'}</dd>
							<dt class="text-faint">Published</dt>
							<dd class="text-text">{formatDate(item.publishedAt)}</dd>
							<dt class="text-faint">Saved</dt>
							<dd class="text-text">{item.savedAt ? relativeTime(item.savedAt) : '—'}</dd>
							<dt class="text-faint">Length</dt>
							<dd class="text-text">
								{item.wordCount ? `${item.wordCount.toLocaleString()} words` : '—'}
								{#if item.wordCount}· {readingTime(item.wordCount)}{/if}
							</dd>
							<dt class="text-faint">Status</dt>
							<dd class="text-text">{read ? SEEN_LABEL : NEW_LABEL}</dd>
							<dt class="text-faint">Extractor</dt>
							<dd class="break-all text-text">{item.content?.extractor ?? '—'}</dd>
							{#if original}
								<dt class="text-faint">URL</dt>
								<dd class="break-all">
									<a
										href={item.url}
										target="_blank"
										rel="noopener noreferrer external"
										class="text-accent hover:underline"
									>
										{withoutScheme(item.url)}
									</a>
								</dd>
							{/if}
						</dl>
					{/if}
				</div>

				<p class="mt-auto flex items-center gap-1 pt-4 text-sm text-faint">
					<kbd>[</kbd> sidebar · <kbd>]</kbd> this panel
				</p>
			</div>
		</aside>
	</div>

	<DeleteItemDialog
		bind:open={deleteOpen}
		title={item.title || hostname(item.url)}
		onconfirm={deleteAndNext}
	/>
</div>
