<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { fade } from 'svelte/transition';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import type { Item } from '#lib/server/db/schema.ts';
	import type { ListCounts, ListFilter, ListView } from '#lib/server/items.ts';
	import { groupItems } from '#lib/groups.ts';
	import { setCurrentItem } from '#lib/current-item.svelte.ts';
	import { hostname } from '#lib/format.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { collapse, motion, ms } from '#lib/motion.svelte.ts';
	import { getShell, hasShell } from '#lib/shell.ts';
	import { MARKED_NEW, MARK_NEW } from '#lib/terminology.ts';
	import {
		deleteItem,
		showUndoToast,
		triage,
		triageMessage,
		type TriageAction
	} from '#lib/triage-client.ts';
	import {
		CHIP_CLASS,
		CHIP_OFF_CLASS,
		CHIP_ON_CLASS,
		GHOST_BUTTON_CLASS,
		ICON_BUTTON_CLASS,
		OUTLINE_BUTTON_CLASS
	} from '#lib/ui.ts';
	import DeleteItemDialog from './DeleteItemDialog.svelte';
	import Icon from './Icon.svelte';
	import InboxRow from './InboxRow.svelte';
	import SnoozeMenu from './SnoozeMenu.svelte';

	type Props = {
		items: Item[];
		nextCursor: string | null;
		view: ListView;
		feedId?: string;
		filter?: ListFilter;
		counts?: ListCounts;
		timezone?: string;
		/** The feed page draws its own header; list pages use the shared one. */
		showHeader?: boolean;
		emptyTitle?: string;
		emptyBody?: string;
	};

	let {
		items,
		nextCursor,
		view,
		feedId,
		filter = 'all',
		counts = { all: 0, new: 0, feeds: 0, saved: 0 },
		timezone = '',
		showHeader = true,
		emptyTitle = 'Nothing here yet.',
		emptyBody = ''
	}: Props = $props();

	const VIEW_META: Record<ListView, { label: string; icon: string }> = {
		inbox: { label: 'Inbox', icon: 'inbox' },
		saved: { label: 'Saved', icon: 'bookmark' },
		pinned: { label: 'Pinned', icon: 'pin' },
		done: { label: 'Done', icon: 'check' },
		all: { label: 'All', icon: 'list' }
	};
	const FILTERS: { filter: ListFilter; label: string }[] = [
		{ filter: 'all', label: 'All' },
		{ filter: 'new', label: 'New' },
		{ filter: 'feeds', label: 'Feeds' },
		{ filter: 'saved', label: 'Saved' }
	];
	const FILTER_EMPTY_COPY: Record<Exclude<ListFilter, 'all'>, { title: string; body: string }> = {
		new: { title: 'No new items.', body: 'Everything in this view has been seen.' },
		feeds: { title: 'No feed items.', body: 'Items from your feeds will appear here.' },
		saved: { title: 'No saved items.', body: 'Articles you save will appear here.' }
	};

	const shell = hasShell() ? getShell() : null;
	const meta = $derived(VIEW_META[view]);
	const sidebarOpen = $derived(shell?.sidebarOpen() ?? true);

	function emptyCopyFor(value: ListFilter): { title: string; body: string } {
		return value === 'all' ? { title: emptyTitle, body: emptyBody } : FILTER_EMPTY_COPY[value];
	}

	// The filter chips stay visible in the empty state, so its copy must match the active filter.
	const emptyState = $derived(emptyCopyFor(filter));

	let rows = $state<Item[]>(untrack(() => [...items]));
	let cursor = $state<string | null>(untrack(() => nextCursor));
	let loading = $state(false);
	let sentinel: HTMLElement | null = $state(null);
	let scrollRoot: HTMLElement | null = $state(null);
	let selectedId = $state<string | null>(
		untrack(() => page.url.searchParams.get('sel') ?? items[0]?.id ?? null)
	);
	let deleteTarget = $state<Item | null>(null);
	let bulkActive = $state(false);
	let now = $state(new Date());
	const bulk = new SvelteSet<string>();
	const collapsed = new SvelteSet<string>();

	let loadedView = untrack(() => view);
	let loadedFilter = untrack(() => filter);

	const bulkIds = $derived([...bulk]);
	// Done is ordered by when items were finished and Pinned holds only pinned rows, so neither
	// view gets a Pinned group, and Done groups by `doneAt` to stay in server order.
	const groupOptions = $derived({
		now,
		timeZone: timezone,
		pinnedFirst: view !== 'done' && view !== 'pinned',
		timeOf: view === 'done' ? (row: Item) => row.doneAt ?? row.enteredInboxAt : undefined
	});
	const groups = $derived(groupItems(rows, groupOptions));
	const displayedRows = $derived(
		groups.flatMap((group) => (collapsed.has(group.key) ? [] : group.items))
	);
	// Rows stay in `rows` for their tick-and-collapse exit, but the selection skips them at once.
	const leaving = new SvelteSet<string>();
	const leaveTimers = new SvelteMap<string, ReturnType<typeof setTimeout>>();
	const selectableRows = $derived(displayedRows.filter((row) => !leaving.has(row.id)));
	const selectedIndex = $derived.by(() => {
		const found = selectableRows.findIndex((row) => row.id === selectedId);
		return found === -1 ? (selectableRows.length > 0 ? 0 : -1) : found;
	});
	// One effective selection: the highlight, shortcuts and the palette all resolve to this row, so
	// they cannot disagree when `selectedId` is null or hidden in a collapsed group.
	const selectedRow = $derived(selectableRows[selectedIndex] ?? null);

	// The command palette's Item group acts on the highlighted row.
	$effect(() => {
		setCurrentItem(
			selectedRow
				? {
						id: selectedRow.id,
						title: selectedRow.title || hostname(selectedRow.url),
						sourceName: selectedRow.sourceName ?? selectedRow.siteName ?? null,
						url: selectedRow.url,
						pinned: selectedRow.pinned
					}
				: null
		);
		return () => setCurrentItem(null);
	});

	function matchesView(row: Item, target: ListView): boolean {
		switch (target) {
			case 'inbox':
				return row.state === 'inbox';
			case 'saved':
				return row.savedAt !== null;
			case 'done':
				return row.state === 'done';
			case 'pinned':
				return row.pinned;
			case 'all':
				return true;
		}
	}

	function mergedRows(fresh: Item[], existing: Item[], target: ListView): Item[] {
		const freshIds = new Set(fresh.map((row) => row.id));
		const merged = [...fresh];
		const mergedIds = new SvelteSet(freshIds);

		// A leaving row is absent from fresh data but must keep its place until it collapses;
		// appending it would make it jump to the bottom of the list mid-animation.
		for (let index = 0; index < existing.length; index += 1) {
			const row = existing[index];
			if (freshIds.has(row.id) || mergedIds.has(row.id) || !leaving.has(row.id)) continue;

			let insertAt = merged.length;
			for (let next = index + 1; next < existing.length; next += 1) {
				const at = merged.findIndex((entry) => entry.id === existing[next].id);
				if (at !== -1) {
					insertAt = at;
					break;
				}
			}
			if (insertAt === merged.length) {
				for (let previous = index - 1; previous >= 0; previous -= 1) {
					const at = merged.findIndex((entry) => entry.id === existing[previous].id);
					if (at !== -1) {
						insertAt = at + 1;
						break;
					}
				}
			}

			merged.splice(insertAt, 0, row);
			mergedIds.add(row.id);
		}

		return merged.filter((row) => matchesView(row, target) || leaving.has(row.id));
	}

	function visibleRows(list: Item[]): Item[] {
		return groupItems(list, groupOptions).flatMap((group) =>
			collapsed.has(group.key) ? [] : group.items
		);
	}

	$effect(() => {
		const fresh = items;
		const incomingCursor = nextCursor;
		const currentView = view;
		const currentFilter = filter;

		untrack(() => {
			if (currentView !== loadedView || currentFilter !== loadedFilter) {
				loadedView = currentView;
				loadedFilter = currentFilter;
				rows = [...fresh];
				cursor = incomingCursor;
				bulk.clear();
				bulkActive = false;
				if (selectedId && !fresh.some((row) => row.id === selectedId)) {
					selectedId = fresh[0]?.id ?? null;
				}
				return;
			}

			rows = mergedRows(fresh, rows, currentView);
			cursor = incomingCursor;
			if (selectedId && !rows.some((row) => row.id === selectedId)) {
				selectedId = rows[0]?.id ?? null;
			}
		});
	});

	$effect(() => {
		if (!rows.some((row) => row.extractStatus === 'pending')) return;

		const timer = setInterval(() => void invalidateAll(), 1_500);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (!shell) return;
		shell.setBulkActive(bulkActive);
		return () => shell.setBulkActive(false);
	});

	function updateSelectionUrl(id: string | null) {
		const url = new URL(page.url.href);
		if (id) url.searchParams.set('sel', id);
		else url.searchParams.delete('sel');
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route selection update
		void replaceState(url, page.state);
	}

	function select(index: number) {
		const row = selectableRows[index];
		if (!row) return;

		selectedId = row.id;
		updateSelectionUrl(row.id);
		void tick().then(() => {
			document.querySelector(`[data-item-id="${row.id}"]`)?.scrollIntoView({ block: 'nearest' });
		});
	}

	function selectById(id: string) {
		selectedId = id;
		updateSelectionUrl(id);
	}

	function openItem(id: string) {
		// The title and icon carry the shared view-transition names; the reader's `onNavigate`
		// runs the transition and clears this once it finishes.
		motion.sharedId = id;
		selectedId = id;
		updateSelectionUrl(id);
		// Carry the active filter into the reader so its split list and neighbours stay in it.
		const search = filter === 'all' ? '' : `?filter=${filter}`;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() plus the filter query
		void goto(`${resolve('/(reader)/item/[id]', { id })}${search}`);
	}

	function openSelected() {
		if (selectedRow) openItem(selectedRow.id);
	}

	function toggleGroup(key: string) {
		const group = groups.find((entry) => entry.key === key);
		const selected = selectedRow;
		if (collapsed.has(key)) {
			collapsed.delete(key);
			return;
		}

		collapsed.add(key);
		if (group?.items.some((row) => row.id === selected?.id)) {
			const next = groups
				.filter((entry) => !collapsed.has(entry.key))
				.flatMap((entry) => entry.items)[0];
			selectedId = next?.id ?? null;
			updateSelectionUrl(selectedId);
		}
	}

	function toggleBulk(id: string) {
		if (bulk.has(id)) bulk.delete(id);
		else bulk.add(id);
		selectedId = id;
		updateSelectionUrl(id);
	}

	function startBulk(id?: string) {
		bulkActive = true;
		if (id) {
			bulk.add(id);
			selectedId = id;
			updateSelectionUrl(id);
		}
	}

	function selectAll() {
		bulkActive = true;
		for (const row of rows) bulk.add(row.id);
	}

	function clearBulk() {
		bulk.clear();
		bulkActive = false;
	}

	/**
	 * Keeps an outgoing row on screen for its tick, then removes it so the `collapse` transition
	 * plays and `flip` closes the gap. The row still carries its new state, so a fresh merge that
	 * arrives while it is leaving cannot resurrect it.
	 */
	function beginLeave(id: string) {
		leaving.add(id);
		const pending = leaveTimers.get(id);
		if (pending) clearTimeout(pending);

		leaveTimers.set(
			id,
			setTimeout(() => {
				leaveTimers.delete(id);
				leaving.delete(id);
				const row = rows.find((entry) => entry.id === id);
				// An undo can bring the row back in a state that belongs to this view; keep it then.
				if (row && !matchesView(row, view)) rows = rows.filter((entry) => entry.id !== id);
			}, ms(180))
		);
	}

	async function applyTriage(action: TriageAction, ids: string[], until?: Date) {
		if (ids.length === 0) return;

		const result = await triage(action, ids, until);
		if (!result?.undoToken) return;

		showUndoToast(triageMessage(action, result.changed, until, result.pinned), result.undoToken);

		const targets = new Set(ids);
		const at = new Date();
		const selected = selectedRow;
		const before = visibleRows(rows);
		const indexBefore = before.findIndex((row) => row.id === selected?.id);

		const updated = rows.map((row) => {
			if (!targets.has(row.id)) return row;
			switch (action) {
				case 'done':
					return {
						...row,
						state: 'done' as const,
						doneReason: 'manual',
						doneAt: at,
						snoozeUntil: null
					};
				case 'snooze':
					return {
						...row,
						state: 'snoozed' as const,
						snoozeUntil: until ?? null,
						doneReason: null,
						doneAt: null
					};
				case 'inbox':
					return {
						...row,
						state: 'inbox' as const,
						snoozeUntil: null,
						doneReason: null,
						doneAt: null,
						enteredInboxAt: at
					};
				case 'pin':
					return { ...row, pinned: result.pinned ?? !row.pinned };
			}
		});

		// Actions that move a row out of this view animate; ones it stays in update in place.
		const outgoing = new Set(
			updated.filter((row) => targets.has(row.id) && !matchesView(row, view)).map((row) => row.id)
		);
		rows = updated;
		for (const id of outgoing) beginLeave(id);

		if (!selected || outgoing.has(selected.id)) {
			const after = visibleRows(rows).filter((row) => !outgoing.has(row.id));
			const next = after[Math.min(Math.max(indexBefore, 0), after.length - 1)];
			selectedId = next?.id ?? null;
			updateSelectionUrl(selectedId);
		}

		clearBulk();
		// Re-read the page so later SSR merges (extraction polling, focus refresh) cannot put the
		// pre-action row back on top of the local change.
		await invalidateAll();
	}

	function triageSelection(action: TriageAction) {
		const ids = bulkActive ? bulkIds : selectedRow ? [selectedRow.id] : [];
		void applyTriage(action, ids);
	}

	async function markNew() {
		if (bulkIds.length === 0) return;

		const results = await Promise.all(
			bulkIds.map((id) =>
				fetch(`/api/items/${encodeURIComponent(id)}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ action: 'unread' })
				})
					.then((response) => response.ok)
					.catch(() => false)
			)
		);
		if (!results.every(Boolean)) {
			toast.error('Could not mark items new.');
			return;
		}

		toast(MARKED_NEW);
		clearBulk();
		await invalidateAll();
	}

	function deleteTitle(target: Item): string {
		return target.title.trim() || hostname(target.url);
	}

	// The dialog's open state is derived from `deleteTarget`, so closing it (Cancel, Escape, the
	// overlay) clears the target here rather than only inside the dialog.
	function getDeleteOpen(): boolean {
		return deleteTarget !== null;
	}

	function setDeleteOpen(open: boolean): void {
		if (!open) deleteTarget = null;
	}

	async function confirmDelete(): Promise<boolean> {
		const target = deleteTarget;
		if (!target) return false;

		const result = await deleteItem(target.id);
		if (result === 'failed') return false;

		const selected = selectedRow;
		const before = visibleRows(rows);
		const indexBefore = before.findIndex((row) => row.id === selected?.id);
		rows = rows.filter((row) => row.id !== target.id);
		bulk.delete(target.id);

		if (!selected || !rows.some((row) => row.id === selected.id)) {
			const after = visibleRows(rows);
			const next = after[Math.min(Math.max(indexBefore, 0), after.length - 1)];
			selectedId = next?.id ?? null;
			updateSelectionUrl(selectedId);
		}

		showUndoToast('Deleted', null);
		deleteTarget = null;
		await invalidateAll();
		return true;
	}

	function openSnooze() {
		if (bulkActive) {
			document.getElementById('bulk-snooze-trigger')?.click();
			return;
		}
		const id = selectedRow?.id;
		if (!id) return;

		// The row actions are hidden until the row is hovered or focused. Reveal them first so the
		// menu measures a visible anchor instead of opening off screen.
		const row = document.querySelector<HTMLElement>(`[data-item-id="${id}"]`);
		row?.querySelector('button')?.focus();
		const trigger = document.getElementById(`snooze-${id}`);
		trigger?.focus();
		trigger?.click();
	}

	function toggleBulkCurrent() {
		if (!selectedRow) return;
		if (!bulkActive) bulkActive = true;
		toggleBulk(selectedRow.id);
	}

	function itemQuery(): string {
		return feedId ? `feedId=${encodeURIComponent(feedId)}` : `view=${view}&filter=${filter}`;
	}

	async function loadMore() {
		if (loading || !cursor) return;
		loading = true;

		try {
			const response = await fetch(
				`/api/items?${itemQuery()}&cursor=${encodeURIComponent(cursor)}`
			);
			if (!response.ok) return;
			const pageData = (await response.json()) as { items: Item[]; nextCursor: string | null };
			const seen = new Set(rows.map((row) => row.id));
			rows = [...rows, ...pageData.items.filter((row) => !seen.has(row.id))];
			cursor = pageData.nextCursor;
		} finally {
			loading = false;
		}
	}

	// Re-observe whenever the sentinel is recreated (filter change, empty state) or the scroll
	// container changes; the node from a previous effect run is detached, so watching it does
	// nothing.
	$effect(() => {
		const target = sentinel;
		if (!target) return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void loadMore();
			},
			{ root: scrollRoot, rootMargin: '600px 0px' }
		);
		observer.observe(target);
		return () => observer.disconnect();
	});

	/** Pulls the newest page and inserts unseen rows above without touching the selection. */
	async function refresh() {
		if (document.visibilityState !== 'visible') return;

		try {
			const response = await fetch(`/api/items?${itemQuery()}`);
			if (!response.ok) return;

			const fresh = (await response.json()) as { items: Item[] };
			const known = new Set(rows.map((row) => row.id));
			const freshById = new Map(fresh.items.map((row) => [row.id, row]));
			const additions = fresh.items.filter((row) => !known.has(row.id));
			rows = [...additions, ...rows.map((row) => freshById.get(row.id) ?? row)];
		} catch {
			// A refresh is best-effort; the next one will catch up.
		}
	}

	function setFilter(next: ListFilter) {
		const url = new URL(page.url.href);
		if (next === 'all') url.searchParams.delete('filter');
		else url.searchParams.set('filter', next);
		url.searchParams.delete('cursor');
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route filter change
		void goto(url, { replace: true, reset: false });
	}

	onMount(() => {
		const unregister = [
			registerShortcut('j', () => select(Math.min(selectedIndex + 1, selectableRows.length - 1))),
			registerShortcut('k', () => select(Math.max(selectedIndex - 1, 0))),
			registerShortcut('o', openSelected),
			registerShortcut('Enter', openSelected),
			registerShortcut('e', () => triageSelection('done')),
			registerShortcut('p', () => triageSelection('pin')),
			registerShortcut('b', openSnooze),
			registerShortcut('x', toggleBulkCurrent),
			registerShortcut('Escape', clearBulk)
		];

		// A history return can mount this component before SvelteKit refreshes `page.url`; read the
		// real URL once the DOM exists so the selected row is restored.
		const fromUrl = new URL(window.location.href).searchParams.get('sel');
		if (fromUrl && rows.some((row) => row.id === fromUrl)) selectedId = fromUrl;

		// A selection restored from ?sel= may be below the fold; bring it into view without moving
		// the page when it is already visible.
		if (selectedId) {
			document
				.querySelector(`[data-item-id="${selectedId}"]`)
				?.scrollIntoView({ block: 'nearest' });
		}

		const onFocus = () => void refresh();
		const onVisibility = () => {
			if (document.visibilityState === 'visible') void refresh();
		};
		const refreshTimer = setInterval(() => void refresh(), 60_000);
		const clockTimer = setInterval(() => (now = new Date()), 60_000);
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			for (const stop of unregister) stop();
			clearInterval(refreshTimer);
			clearInterval(clockTimer);
			for (const timer of leaveTimers.values()) clearTimeout(timer);
			leaveTimers.clear();
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});
</script>

<div class="relative flex h-full min-h-0 flex-col" data-testid="item-list" data-view={view}>
	{#if showHeader}
		<!-- Phone header: a large title, Select and the filter chips. -->
		<header class="shrink-0 px-2 pt-[max(env(safe-area-inset-top),54px)] md:hidden">
			<div class="flex h-12 items-center gap-1">
				<h1 class="flex-1 px-2 text-xl font-semibold tracking-tight">{meta.label}</h1>
				{#if bulkActive}
					<button type="button" class={[GHOST_BUTTON_CLASS, 'px-2 text-sm']} onclick={selectAll}>
						Select all
					</button>
					<button
						type="button"
						class={[OUTLINE_BUTTON_CLASS, 'px-2.5 text-sm']}
						onclick={clearBulk}
					>
						Cancel
					</button>
				{:else}
					<button
						type="button"
						class={[ICON_BUTTON_CLASS, 'size-11 rounded-full']}
						aria-label="Select items"
						title="Select items"
						onclick={() => startBulk()}
					>
						<Icon name="select" size={20} />
					</button>
				{/if}
			</div>
			{#if !bulkActive}
				<div
					role="tablist"
					aria-label={`${meta.label} filter`}
					class="flex gap-1.5 overflow-x-auto px-2 pt-1 pb-3"
				>
					{#each FILTERS as chip (chip.filter)}
						{@const selectedChip = filter === chip.filter}
						<button
							type="button"
							role="tab"
							aria-selected={selectedChip}
							class={[CHIP_CLASS, selectedChip ? CHIP_ON_CLASS : CHIP_OFF_CLASS, 'h-8 px-3']}
							onclick={() => setFilter(chip.filter)}
						>
							{chip.label}
							<span class="font-normal text-muted tabular-nums">{counts[chip.filter]}</span>
						</button>
					{/each}
				</div>
			{/if}
		</header>

		<!-- Desktop and tablet header. Tablet bulk mode gets the larger top bar from its artboard. -->
		<header
			class="hidden h-[52px] shrink-0 items-center gap-2 border-b border-border pr-3 pl-4 md:flex md:h-14 lg:h-[52px]"
		>
			{#if bulkActive}
				<h1 class="flex-1 text-lg font-semibold tracking-tight lg:text-md">{meta.label}</h1>
				<button type="button" class={[GHOST_BUTTON_CLASS, 'md:h-9 md:px-3.5']} onclick={selectAll}>
					Select all
				</button>
				<button
					type="button"
					class={[OUTLINE_BUTTON_CLASS, 'md:h-9 md:px-3.5']}
					onclick={clearBulk}
				>
					Cancel
				</button>
			{:else}
				<Icon name={meta.icon} size={14} class="shrink-0 text-muted" />
				<h1 class="mr-2 text-base font-medium text-text">{meta.label}</h1>
				<div role="tablist" aria-label={`${meta.label} filter`} class="flex gap-0.5">
					{#each FILTERS as chip (chip.filter)}
						{@const selectedChip = filter === chip.filter}
						<button
							type="button"
							role="tab"
							aria-selected={selectedChip}
							class={[CHIP_CLASS, selectedChip ? CHIP_ON_CLASS : CHIP_OFF_CLASS]}
							onclick={() => setFilter(chip.filter)}
						>
							{chip.label}
							<span class="font-normal text-muted tabular-nums">{counts[chip.filter]}</span>
						</button>
					{/each}
				</div>
				<span class="flex-1"></span>
				{#if shell}
					<button
						type="button"
						class={ICON_BUTTON_CLASS}
						aria-label="Search"
						title="Search (Ctrl+/)"
						onclick={() => shell.openPalette()}
					>
						<Icon name="search" size={16} />
					</button>
					<button
						type="button"
						class={[ICON_BUTTON_CLASS, 'hidden lg:grid']}
						aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
						title={sidebarOpen ? 'Collapse sidebar ([)' : 'Expand sidebar ([)'}
						onclick={() => shell.toggleSidebar()}
					>
						<Icon name={sidebarOpen ? 'panel-left' : 'panel-right'} size={16} />
					</button>
				{/if}
			{/if}
		</header>
	{/if}

	<div
		bind:this={scrollRoot}
		class="min-h-0 flex-1 overflow-y-auto pb-24"
		data-testid="item-scroll"
	>
		{#if rows.length === 0}
			{#if view === 'inbox' && filter === 'all'}
				<div
					in:fade={{ duration: ms(240) }}
					class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[18vh]"
				>
					<div class="flex items-center gap-3 text-left">
						<svg
							width="28"
							height="28"
							viewBox="0 0 28 28"
							class="fx-tick shrink-0"
							data-on="true"
							role="img"
							aria-label="Inbox zero"
						>
							<circle
								cx="14"
								cy="14"
								r="12"
								fill="none"
								class="stroke-success"
								stroke-width="1.5"
							/>
							<path
								d="M8.5 14.5l4 4 7-8"
								fill="none"
								class="stroke-success"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
								style="stroke-dasharray: 20; stroke-dashoffset: 20"
							/>
						</svg>
						<div>
							<p class="text-base font-medium text-text">Inbox zero</p>
							<p class="text-base text-muted">Nothing waiting.</p>
						</div>
					</div>
				</div>
			{:else}
				<div class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[18vh] text-center">
					<p class="text-base font-medium text-text">{emptyState.title}</p>
					{#if emptyState.body}
						<p class="mt-1 max-w-[300px] text-base leading-relaxed text-muted">
							{emptyState.body}
						</p>
					{/if}
				</div>
			{/if}
		{:else}
			{#each groups as group (group.key)}
				{@const isCollapsed = collapsed.has(group.key)}
				<section aria-labelledby={`group-${group.key}`}>
					<h2 id={`group-${group.key}`}>
						<button
							type="button"
							class="flex h-9 w-full items-center gap-2 border-b border-soft bg-group px-4 text-left focus:outline-none md:px-5 lg:h-[34px]"
							aria-expanded={!isCollapsed}
							onclick={() => toggleGroup(group.key)}
						>
							<Icon
								name={isCollapsed ? 'chevron-down' : 'chevron-up'}
								size={10}
								class="shrink-0 text-muted"
							/>
							<span class="text-base font-medium text-text">{group.label}</span>
							<span class="text-base text-muted">{group.count}</span>
						</button>
					</h2>

					{#if !isCollapsed}
						<ul aria-label={`${group.label} items`}>
							{#each group.items as row (row.id)}
								<li
									animate:flip={{ duration: ms(200) }}
									transition:collapse={{ duration: ms(220) }}
								>
									<InboxRow
										root="div"
										item={row}
										leaving={leaving.has(row.id)}
										{timezone}
										selected={row.id === selectedRow?.id}
										bulkMode={bulkActive}
										bulkSelected={bulk.has(row.id)}
										onselect={() => (bulkActive ? toggleBulk(row.id) : selectById(row.id))}
										onopen={() => openItem(row.id)}
										ondone={() => void applyTriage('done', [row.id])}
										onpin={() => void applyTriage('pin', [row.id])}
										oninbox={() => void applyTriage('inbox', [row.id])}
										onsnooze={(at: Date) => void applyTriage('snooze', [row.id], at)}
										onbulkstart={() => startBulk(row.id)}
										ondelete={() => (deleteTarget = row)}
									/>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/each}
			{#if cursor}
				<div bind:this={sentinel} class="flex h-10 items-center justify-center">
					{#if loading}<span class="text-sm text-faint">Loading…</span>{/if}
				</div>
			{/if}
		{/if}
	</div>
	{#if bulkActive}
		<div
			class="absolute left-1/2 z-30 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-bg px-2 py-1.5 whitespace-nowrap shadow-lg max-md:bottom-4 max-md:gap-0 max-md:px-1.5 md:bottom-7 md:h-14 md:px-3 md:py-0"
			role="toolbar"
			aria-label={`${bulk.size} selected`}
			data-testid="bulk-bar"
		>
			<span class="px-2 text-base font-medium text-text max-md:px-1 max-md:text-sm">
				{bulk.size} selected
			</span>
			<span class="mx-1 h-6 w-px bg-border" aria-hidden="true"></span>
			<button
				type="button"
				class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-base font-medium text-text hover:bg-hover focus:outline-none max-md:h-7 max-md:gap-1 max-md:px-1.5 max-md:text-sm"
				onclick={() => triageSelection('done')}
			>
				<Icon name="check" size={14} class="text-success" />
				Done
			</button>
			<SnoozeMenu
				id="bulk-snooze-trigger"
				onselect={(at: Date) => void applyTriage('snooze', bulkIds, at)}
				class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-base font-medium text-text hover:bg-hover focus:outline-none max-md:h-7 max-md:gap-1 max-md:px-1.5 max-md:text-sm"
				ariaLabel="Snooze selected"
			>
				<Icon name="clock" size={14} class="text-muted" />
				Snooze
			</SnoozeMenu>
			<button
				type="button"
				class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-base font-medium text-text hover:bg-hover focus:outline-none max-md:h-7 max-md:gap-1 max-md:px-1.5 max-md:text-sm"
				onclick={() => triageSelection('pin')}
			>
				<Icon name="pin" size={14} class="text-muted" />
				Pin
			</button>
			<button
				type="button"
				class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-base font-medium text-text hover:bg-hover focus:outline-none max-md:h-7 max-md:gap-1 max-md:px-1.5 max-md:text-sm"
				onclick={() => void markNew()}
			>
				<Icon name="select" size={14} class="text-accent" />
				{MARK_NEW}
			</button>
			{#if !showHeader}
				<button
					type="button"
					class="h-8 rounded-full px-2.5 text-base text-muted hover:bg-hover hover:text-text focus:outline-none"
					onclick={clearBulk}
				>
					Cancel
				</button>
			{/if}
		</div>
	{/if}
</div>

<DeleteItemDialog
	bind:open={getDeleteOpen, setDeleteOpen}
	title={deleteTarget ? deleteTitle(deleteTarget) : ''}
	onconfirm={confirmDelete}
/>
