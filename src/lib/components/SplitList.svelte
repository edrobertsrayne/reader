<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Item } from '#lib/server/db/schema.ts';
	import type { ListCounts, ListFilter } from '#lib/server/items.ts';
	import { hostname, readingTime, relativeTime } from '#lib/format.ts';
	import { CHIP_CLASS, CHIP_OFF_CLASS, CHIP_ON_CLASS } from '#lib/ui.ts';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';

	type Inbox = {
		filter: ListFilter;
		counts: ListCounts;
		items: Item[];
		nextCursor: string | null;
	};

	let { inbox, currentId }: { inbox: Inbox; currentId: string } = $props();

	// Opening a row keeps the chosen filter, so the list does not jump back to All.
	const search = $derived(inbox.filter === 'all' ? '' : `?filter=${inbox.filter}`);

	const chips: { filter: ListFilter; label: string }[] = [
		{ filter: 'all', label: 'All' },
		{ filter: 'new', label: 'New' },
		{ filter: 'feeds', label: 'Feeds' },
		{ filter: 'saved', label: 'Saved' }
	];

	// Pages fetched on scroll belong to the data they extend; a fresh `inbox` (after a triage
	// action or a filter change) drops them and starts again from the first page.
	let loaded = $state<{ source: Inbox; rows: Item[]; cursor: string | null } | null>(null);
	let loading = $state(false);
	let sentinel = $state<HTMLElement | null>(null);
	let listEl = $state<HTMLElement | null>(null);

	const extra = $derived(loaded?.source === inbox ? loaded.rows : []);
	const cursor = $derived(loaded?.source === inbox ? loaded.cursor : inbox.nextCursor);
	// Same order as the inbox list and the reader's prev/next: pinned first, then as loaded.
	const rows = $derived.by(() => {
		const all = [...inbox.items, ...extra];
		return [...all.filter((row) => row.pinned), ...all.filter((row) => !row.pinned)];
	});

	const RING = 15.71;

	function ring(row: Item) {
		const progress = Math.min(1, Math.max(0, row.progress));
		return {
			dash: `${(progress * RING).toFixed(2)} ${RING}`,
			label: progress > 0 ? `${Math.round(progress * 100)}% read` : 'Not started'
		};
	}

	function setFilter(next: ListFilter) {
		const url = new URL(page.url.href);
		if (next === 'all') url.searchParams.delete('filter');
		else url.searchParams.set('filter', next);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route filter change
		void goto(url, { replace: true, reset: false });
	}

	async function loadMore() {
		const source = inbox;
		const next = cursor;
		if (loading || !next) return;
		loading = true;

		try {
			const query = `view=inbox&filter=${source.filter}&cursor=${encodeURIComponent(next)}`;
			const response = await fetch(`/api/items?${query}`);
			// A triage action or filter change replaced the list while this page was loading.
			if (!response.ok || inbox !== source) return;

			const more = (await response.json()) as { items: Item[]; nextCursor: string | null };
			const seen = new Set(rows.map((row) => row.id));
			loaded = {
				source,
				rows: [...extra, ...more.items.filter((row) => !seen.has(row.id))],
				cursor: more.nextCursor
			};
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		const el = sentinel;
		if (!el) return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void loadMore();
			},
			{ root: listEl, rootMargin: '400px 0px' }
		);
		observer.observe(el);
		return () => observer.disconnect();
	});

	// Opening another article keeps its row in view.
	$effect(() => {
		const id = currentId;
		void tick().then(() => {
			listEl?.querySelector(`[data-item-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
		});
	});
</script>

<section
	aria-label="Inbox"
	class="flex w-[372px] shrink-0 flex-col border-r border-border"
	data-testid="split-list"
>
	<header class="shrink-0 border-b border-border pr-2 pl-4">
		<div class="flex h-[52px] items-center">
			<h2 class="flex-1 text-lg font-semibold tracking-tight">Inbox</h2>
			<a
				href={resolve('/(app)/search')}
				class="grid size-10 place-items-center rounded-lg text-muted hover:bg-hover hover:text-text"
				aria-label="Search"
				title="Search (/)"
			>
				<Icon name="search" size={16} />
			</a>
		</div>

		<div role="group" aria-label="Inbox filter" class="flex gap-1.5 pb-3">
			{#each chips as chip (chip.filter)}
				{@const selected = inbox.filter === chip.filter}
				<button
					type="button"
					aria-pressed={selected}
					class={[CHIP_CLASS, selected ? CHIP_ON_CLASS : CHIP_OFF_CLASS]}
					onclick={() => setFilter(chip.filter)}
				>
					{chip.label}
					<span class="font-normal text-muted tabular-nums">{inbox.counts[chip.filter]}</span>
				</button>
			{/each}
		</div>
	</header>

	<ul class="min-h-0 flex-1 overflow-y-auto" bind:this={listEl} data-testid="split-rows">
		{#each rows as row (row.id)}
			{@const current = row.id === currentId}
			{@const progress = ring(row)}
			{@const source = row.sourceName || row.siteName || hostname(row.url)}
			<li
				class={['relative border-b border-border', current ? 'bg-sel' : 'hover:bg-hover']}
				data-item-id={row.id}
			>
				{#if current}
					<span class="absolute inset-y-0 left-0 w-[3px] bg-accent" aria-hidden="true"></span>
				{:else if !row.readAt}
					<span
						class="absolute top-[19px] left-[7px] size-[5px] rounded-full bg-accent"
						aria-hidden="true"
					></span>
				{/if}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() plus the filter query -->
				<a
					href={`${resolve('/(reader)/item/[id]', { id: row.id })}${search}`}
					aria-current={current ? 'page' : undefined}
					class="flex gap-3 py-3 pr-3.5 pl-[18px] focus:outline-none focus-visible:bg-hover"
				>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					<svg
						role="img"
						aria-label={progress.label}
						width="15"
						height="15"
						viewBox="0 0 14 14"
						class="mt-0.5 shrink-0"
					>
						<circle
							cx="7"
							cy="7"
							r="6"
							fill="none"
							stroke={row.progress > 0 ? 'var(--accent)' : 'var(--faint)'}
							stroke-width="1.5"
						/>
						<circle
							cx="7"
							cy="7"
							r="2.5"
							fill="none"
							stroke="var(--accent)"
							stroke-width="5"
							stroke-dasharray={progress.dash}
							transform="rotate(-90 7 7)"
						/>
					</svg>
					<span class="flex min-w-0 flex-1 flex-col gap-1">
						<span
							class={[
								'line-clamp-2 text-md leading-[1.3]',
								row.readAt ? 'font-normal text-body' : 'font-semibold text-text'
							]}
						>
							{row.title || hostname(row.url)}
						</span>
						<span class="flex items-center gap-1.5 text-sm text-muted">
							<FeedIcon
								name={source}
								faviconUrl={row.sourceName ? `/api/items/${row.id}/favicon` : null}
								size={14}
							/>
							<span class="truncate">
								{row.wordCount ? `${source} · ${readingTime(row.wordCount)}` : source}
							</span>
							<span class="flex-1"></span>
							<span class="shrink-0">{relativeTime(row.enteredInboxAt)}</span>
						</span>
					</span>
				</a>
			</li>
		{:else}
			<li class="px-4 py-10 text-center text-base text-muted">Nothing here.</li>
		{/each}
		{#if cursor}
			<li bind:this={sentinel} class="flex h-10 items-center justify-center" aria-hidden="true">
				{#if loading}<span class="text-sm text-faint">Loading…</span>{/if}
			</li>
		{/if}
	</ul>
</section>
