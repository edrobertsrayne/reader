<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { readingStyle } from '#lib/reading.ts';
	import { hostname, readingTime, relativeTime } from '#lib/format.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import Icon from '#lib/components/Icon.svelte';
	import TypographyPopover from '#lib/components/TypographyPopover.svelte';
	import SnoozeMenu from '#lib/components/SnoozeMenu.svelte';
	import { nextInboxItem, showUndoToast, triage } from '#lib/triage-client.ts';
	import type { Typography } from '#lib/server/db/schema.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const item = $derived(data.item);
	const headings = $derived(data.headings);
	const failed = $derived(item.extractStatus === 'failed');
	const pending = $derived(item.extractStatus === 'pending');
	const hasContent = $derived(Boolean(item.content));
	const tryingHarder = $derived(pending && hasContent);

	let typography = $state<Typography>(untrack(() => data.settings.typography));
	let sidebarOpen = $state(false);
	let infoOpen = $state(untrack(() => data.settings.infoOpen));
	let infoSheetOpen = $state(false);
	let isPhone = $state(false);
	let tab = $state<'contents' | 'info' | null>(null);
	let progress = $state(untrack(() => item.progress));
	let read = $state(untrack(() => Boolean(item.readAt)));
	let activeHeading = $state<string | null>(untrack(() => headings[0]?.id ?? null));
	let scroller = $state<HTMLDivElement | null>(null);
	let restored = $state(false);
	let articleEl = $state<HTMLElement | null>(null);
	let markerEl = $state<HTMLElement | null>(null);
	let currentBlock: HTMLElement | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let lastSent = untrack(() => item.progress);

	const activeTab = $derived(tab ?? (headings.length >= 3 ? 'contents' : 'info'));
	const infoVisible = $derived(isPhone ? infoSheetOpen : infoOpen);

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
			if (!next) toast('Marked unread');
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
		window.open(item.url, '_blank', 'noopener,noreferrer');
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
		const max = scroller.scrollHeight - scroller.clientHeight;
		return max > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / max)) : 0;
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

	async function sendProgress(keepalive = false) {
		if (Math.abs(progress - lastSent) < 0.01) return;
		lastSent = progress;
		try {
			await fetch(`/api/items/${item.id}`, {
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
		progress = currentProgress();
		updateActiveHeading();

		if (!restored) return;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void sendProgress(), 800);
	}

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
		if (!read) void setRead(true);

		const phoneQuery = window.matchMedia('(max-width: 767px)');
		const updatePhone = () => (isPhone = phoneQuery.matches);
		updatePhone();
		phoneQuery.addEventListener('change', updatePhone);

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

		void tick().then(() => {
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					if (scroller) {
						const max = scroller.scrollHeight - scroller.clientHeight;
						scroller.scrollTop = item.progress * Math.max(0, max);
					}
					progress = item.progress;
					restored = true;
					updateActiveHeading();
				});
			});
		});

		return () => {
			for (const stop of unregister) stop();
			phoneQuery.removeEventListener('change', updatePhone);
			clearTimeout(saveTimer);
			void sendProgress(true);
		};
	});
</script>

<svelte:head>
	<title>{item.title || 'Reading'} · reader</title>
</svelte:head>

<div class="flex h-dvh overflow-hidden bg-bg text-text">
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
			'flex shrink-0 flex-col border-r border-border bg-side transition-[width] duration-200',
			sidebarOpen
				? 'w-[220px] max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30'
				: 'w-14 max-md:hidden'
		]}
	>
		<div class="flex h-[52px] items-center gap-2 px-2">
			<button
				type="button"
				class="grid size-8 shrink-0 place-items-center rounded-md text-[17px] text-accent hover:bg-hover focus:outline-none"
				aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
				title="Sidebar ([)"
				onclick={() => (sidebarOpen = !sidebarOpen)}
			>
				◐
			</button>
			{#if sidebarOpen}
				<span class="flex-1 truncate text-[13px] font-semibold tracking-tight">reader</span>
				<Icon name="panel-left" size={15} class="text-muted" />
			{/if}
		</div>

		<nav class="px-2">
			<a
				href={resolve('/(app)')}
				class={[
					'flex h-8 items-center gap-2 rounded-md text-[13px] text-muted hover:bg-hover hover:text-text',
					sidebarOpen ? 'px-2' : 'justify-center'
				]}
				title="Back to inbox (u)"
				onclick={(event) => {
					event.preventDefault();
					backToInbox();
				}}
			>
				<Icon name="inbox" size={16} class="shrink-0" />
				{#if sidebarOpen}<span class="flex-1">Inbox</span><kbd>u</kbd>{/if}
			</a>
		</nav>

		{#if sidebarOpen}
			<p class="mt-auto px-4 pb-4 text-[11px] leading-relaxed text-faint">
				<kbd>[</kbd> collapses this rail · <kbd>]</kbd> toggles the info rail
			</p>
		{/if}
	</aside>

	<main class="relative flex min-w-0 flex-1 flex-col">
		<div
			class="pointer-events-none absolute top-0 left-0 z-20 h-0.5 bg-accent"
			style:width={`${progress * 100}%`}
			data-testid="reader-progress"
			aria-hidden="true"
		></div>

		<header class="absolute inset-x-0 top-0 z-10 flex h-[52px] items-center gap-1 px-2">
			<button
				type="button"
				class="flex h-[30px] items-center gap-1.5 rounded-[7px] px-2 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none"
				title="Back to inbox (u)"
				onclick={backToInbox}
			>
				<Icon name="back" size={15} />
				<span class="hidden sm:inline">Inbox</span>
			</button>

			<button
				type="button"
				class="grid size-[30px] place-items-center rounded-[7px] text-muted hover:bg-hover hover:text-text focus:outline-none max-md:grid"
				aria-label="Toggle sidebar"
				title="Sidebar ([)"
				onclick={() => (sidebarOpen = !sidebarOpen)}
			>
				<Icon name="panel-left" size={15} />
			</button>

			<span class="flex-1"></span>

			<div class="flex items-center gap-0.5">
				<button
					type="button"
					class="grid size-[30px] place-items-center rounded-[7px] text-muted hover:bg-hover hover:text-text focus:outline-none"
					aria-label="Mark done"
					title="Done and next (e)"
					data-testid="reader-done"
					onclick={() => void markDoneAndNext()}
				>
					<Icon name="check" size={15} />
				</button>

				<SnoozeMenu
					id="reader-snooze"
					onselect={(at: Date) => void snoozeItem(at)}
					class="grid size-[30px] place-items-center rounded-[7px] text-muted hover:bg-hover hover:text-text focus:outline-none"
					ariaLabel="Snooze"
					title="Snooze (b)"
				>
					<Icon name="clock" size={15} />
				</SnoozeMenu>

				<button
					type="button"
					class={[
						'grid size-[30px] place-items-center rounded-[7px] text-muted hover:bg-hover hover:text-text focus:outline-none',
						item.pinned && 'bg-hover text-accent'
					]}
					aria-label={item.pinned ? 'Unpin' : 'Pin'}
					aria-pressed={item.pinned}
					title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
					data-testid="reader-pin"
					onclick={() => void togglePin()}
				>
					<Icon name="pin" size={15} />
				</button>
			</div>

			<span
				class="hidden px-2 text-[12px] text-faint tabular-nums sm:inline"
				aria-label="Reading progress"
			>
				{Math.round(progress * 100)}%
			</span>

			{#if tryingHarder}
				<span class="px-2 text-[11px] text-muted" data-testid="try-harder-pending">
					Trying harder…
				</span>
			{/if}

			{#if hasContent}
				<TypographyPopover {typography} onchange={changeTypography} />
			{/if}

			<button
				type="button"
				class={[
					'grid size-[30px] place-items-center rounded-[7px] text-muted hover:bg-hover hover:text-text focus:outline-none',
					infoOpen && 'bg-hover text-text'
				]}
				aria-label="Toggle info panel"
				aria-pressed={infoOpen}
				title="Info panel (])"
				onclick={toggleInfo}
			>
				<Icon name="info" size={15} />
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
					<p class="text-[16px] font-semibold">We couldn't extract this article</p>
					<p class="mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted">
						{item.extractError ||
							'The page may be a video, a login wall, or an unsupported format. Your save is safe.'}
					</p>
					<div class="mt-5 flex flex-wrap items-center justify-center gap-2">
						{#if data.tryHarder}
							<button
								type="button"
								data-testid="try-harder"
								class="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-60"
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
							class="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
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
					<p class="text-[16px] font-semibold">Extracting this article…</p>
					<p class="mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted">
						It will appear here as soon as the page has been read and cleaned up.
					</p>
					<a
						href={item.url}
						target="_blank"
						rel="noopener noreferrer external"
						class="mt-5 inline-flex h-8 items-center gap-2 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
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

					<div class="reader-body">
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized by extract() before storage -->
						{@html item.content.html}
					</div>

					<p class="reader-fin" aria-hidden="true">❦</p>
				</article>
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
				? 'w-[280px] border-l border-border max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:h-[62dvh] max-md:w-full max-md:rounded-t-2xl max-md:border-t max-md:border-l-0'
				: 'w-0 border-l-0 max-md:hidden'
		]}
		data-testid="info-panel"
	>
		<div class="flex h-full w-[280px] flex-col p-3.5 max-md:w-full">
			<div class="mb-2 flex items-center justify-between md:hidden">
				<span class="text-[12px] font-medium text-text">Info</span>
				<button
					type="button"
					class="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none"
					aria-label="Close info panel"
					onclick={() => (infoSheetOpen = false)}
				>
					<Icon name="close" size={14} />
				</button>
			</div>

			{#if item.state === 'done'}
				<button
					type="button"
					class="mb-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-bg px-2 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
					onclick={() => void moveToInbox()}
				>
					<Icon name="inbox" size={14} />
					Move to inbox
				</button>
			{/if}

			<div class="grid grid-cols-2 gap-1.5">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external original URL -->
				<a
					href={item.url}
					target="_blank"
					rel="noopener noreferrer external"
					class="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-bg px-2 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
				>
					Open original
					<kbd class="ml-auto">v</kbd>
				</a>
				<button
					type="button"
					class="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-bg px-2 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
					onclick={() => void setRead(!read)}
				>
					{read ? 'Mark unread' : 'Mark read'}
					<kbd class="ml-auto">⇧u</kbd>
				</button>
			</div>

			{#if hasContent && data.tryHarder}
				<button
					type="button"
					class="mt-1.5 flex h-8 w-full items-center gap-1.5 rounded-lg border border-border bg-bg px-2 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-60"
					disabled={pending}
					onclick={runTryHarder}
				>
					<Icon name="wand" size={14} />
					{pending ? 'Trying harder…' : 'Try harder'}
				</button>
			{/if}

			{#if hasContent}
				<div class="mx-0.5 my-4">
					<div class="mb-1.5 flex justify-between text-[12px] text-muted tabular-nums">
						<span>Reading progress</span>
						<span>{Math.round(progress * 100)}%</span>
					</div>
					<span class="block h-1 rounded bg-border">
						<span class="block h-full rounded bg-accent" style:width={`${progress * 100}%`}></span>
					</span>
				</div>
			{/if}

			{#if item.extractError && item.extractStatus === 'ok'}
				<p
					class="mb-3 rounded-md border border-accent/40 bg-accent/5 px-2.5 py-2 text-[11.5px] leading-relaxed text-accent"
					role="alert"
				>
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
							'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-[12px] font-medium',
							activeTab === 'contents' ? 'bg-bg text-text shadow-sm' : 'text-muted'
						]}
						onclick={() => (tab = 'contents')}
					>
						<Icon name="list" size={13} />
						Contents
					</button>
				{/if}
				<button
					type="button"
					role="tab"
					aria-selected={activeTab === 'info'}
					class={[
						'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-[12px] font-medium',
						activeTab === 'info' ? 'bg-bg text-text shadow-sm' : 'text-muted'
					]}
					onclick={() => (tab = 'info')}
				>
					<Icon name="info" size={13} />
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
										'w-full border-l-2 py-[7px] pr-2 text-left text-[12.5px]',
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
					<dl class="grid grid-cols-[76px_1fr] gap-x-2 gap-y-2.5 px-0.5 text-[12.5px]">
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
						<dd class="text-text">{read ? 'Read' : 'Unread'}</dd>
						<dt class="text-faint">Extractor</dt>
						<dd class="break-all text-text">{item.content?.extractor ?? '—'}</dd>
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
					</dl>
				{/if}
			</div>

			<p class="mt-auto flex items-center gap-1 pt-4 text-[11.5px] text-faint">
				<kbd>[</kbd> sidebar · <kbd>]</kbd> this panel
			</p>
		</div>
	</aside>
</div>
