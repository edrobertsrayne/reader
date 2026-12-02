<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Item } from '#lib/server/db/schema.ts';
	import type { ListView } from '#lib/server/items.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { showUndoToast, triage, type TriageAction } from '#lib/triage-client.ts';
	import Icon from './Icon.svelte';
	import InboxRow from './InboxRow.svelte';
	import SnoozeMenu from './SnoozeMenu.svelte';

	type Props = {
		items: Item[];
		nextCursor: string | null;
		view: ListView;
		feedId?: string;
	};

	let { items, nextCursor, view, feedId }: Props = $props();

	let rows = $state<Item[]>(untrack(() => [...items]));
	let cursor = $state<string | null>(untrack(() => nextCursor));
	let loading = $state(false);
	let sentinel: HTMLElement | null = $state(null);
	let selectedId = $state<string | null>(
		untrack(() => page.url.searchParams.get('sel') ?? items[0]?.id ?? null)
	);
	const bulk = new SvelteSet<string>();

	const bulkIds = $derived([...bulk]);
	const bulkMode = $derived(bulk.size > 0);

	const selectedIndex = $derived.by(() => {
		const found = rows.findIndex((row) => row.id === selectedId);
		return found === -1 ? (rows.length > 0 ? 0 : -1) : found;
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
		return [...fresh, ...existing.filter((row) => !freshIds.has(row.id))].filter((row) =>
			matchesView(row, target)
		);
	}

	$effect(() => {
		const fresh = items;
		rows = mergedRows(
			fresh,
			untrack(() => rows),
			view
		);
		cursor = nextCursor;
	});

	$effect(() => {
		if (!rows.some((row) => row.extractStatus === 'pending')) return;

		const timer = setInterval(() => void invalidateAll(), 1_500);
		return () => clearInterval(timer);
	});

	function select(index: number) {
		const row = rows[index];
		if (!row) return;

		selectedId = row.id;
		void tick().then(() => {
			document.querySelector(`[data-item-id="${row.id}"]`)?.scrollIntoView({ block: 'nearest' });
		});
	}

	function openItem(id: string) {
		selectedId = id;
		void goto(resolve('/(reader)/item/[id]', { id }));
	}

	function openSelected() {
		const row = rows[selectedIndex];
		if (row) openItem(row.id);
	}

	function toggleBulk(id: string) {
		if (bulk.has(id)) bulk.delete(id);
		else bulk.add(id);
		selectedId = id;
	}

	function startBulk(id: string) {
		bulk.add(id);
		selectedId = id;
	}

	function clearBulk() {
		bulk.clear();
	}

	function formatWhen(at: Date): string {
		return new Intl.DateTimeFormat(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(at);
	}

	function messageFor(action: TriageAction, count: number, until?: Date, pinned?: boolean): string {
		const multiple = count > 1 ? `${count} items ` : '';
		switch (action) {
			case 'done':
				return count > 1 ? `${count} items moved to Done` : 'Moved to Done';
			case 'snooze':
				return until ? `Snoozed until ${formatWhen(until)}` : 'Snoozed';
			case 'pin':
				if (pinned) return multiple ? `${multiple}pinned` : 'Pinned';
				return multiple ? `${multiple}unpinned` : 'Unpinned';
			case 'inbox':
				return count > 1 ? `${count} items moved to Inbox` : 'Moved to Inbox';
		}
	}

	async function applyTriage(action: TriageAction, ids: string[], until?: Date) {
		if (ids.length === 0) return;

		const result = await triage(action, ids, until);
		if (!result?.undoToken) return;

		showUndoToast(messageFor(action, result.changed, until, result.pinned), result.undoToken);

		const targets = new Set(ids);
		const at = new Date();
		const indexBefore = rows.findIndex((row) => row.id === selectedId);

		rows = rows
			.map((row) => {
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
			})
			.filter((row) => matchesView(row, view));

		if (selectedId && !rows.some((row) => row.id === selectedId)) {
			const next = rows[Math.min(Math.max(indexBefore, 0), rows.length - 1)];
			selectedId = next?.id ?? null;
		}

		clearBulk();
		// Re-read the page so later SSR merges (extraction polling, focus refresh) cannot put the
		// pre-action row back on top of the local change.
		await invalidateAll();
	}

	function triageSelection(action: TriageAction) {
		const ids = bulkMode ? bulkIds : selectedId ? [selectedId] : [];
		void applyTriage(action, ids);
	}

	function openSnooze() {
		if (bulkMode) {
			document.getElementById('bulk-snooze-trigger')?.click();
			return;
		}
		if (!selectedId) return;

		// The row actions are hidden until the row is hovered or focused. Reveal them first so the
		// menu measures a visible anchor instead of opening off screen.
		const row = document.querySelector<HTMLElement>(`[data-item-id="${selectedId}"]`);
		row?.querySelector('button')?.focus();
		const trigger = document.getElementById(`snooze-${selectedId}`);
		trigger?.focus();
		trigger?.click();
	}

	function toggleBulkCurrent() {
		const row = rows[selectedIndex];
		if (row) toggleBulk(row.id);
	}

	async function loadMore() {
		if (loading || !cursor) return;
		loading = true;

		try {
			const query = feedId ? `feedId=${encodeURIComponent(feedId)}` : `view=${view}`;
			const response = await fetch(`/api/items?${query}&cursor=${encodeURIComponent(cursor)}`);
			if (!response.ok) return;
			const pageData = (await response.json()) as { items: Item[]; nextCursor: string | null };
			const seen = new Set(rows.map((row) => row.id));
			rows = [...rows, ...pageData.items.filter((row) => !seen.has(row.id))];
			cursor = pageData.nextCursor;
		} finally {
			loading = false;
		}
	}

	/** Pulls the newest page and inserts unseen rows above without touching the selection. */
	async function refresh() {
		if (document.visibilityState !== 'visible') return;

		try {
			const query = feedId ? `feedId=${encodeURIComponent(feedId)}` : `view=${view}`;
			const response = await fetch(`/api/items?${query}`);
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

	onMount(() => {
		const unregister = [
			registerShortcut('j', () => select(Math.min(selectedIndex + 1, rows.length - 1))),
			registerShortcut('k', () => select(Math.max(selectedIndex - 1, 0))),
			registerShortcut('o', openSelected),
			registerShortcut('Enter', openSelected),
			registerShortcut('e', () => triageSelection('done')),
			registerShortcut('p', () => triageSelection('pin')),
			registerShortcut('b', openSnooze),
			registerShortcut('x', toggleBulkCurrent),
			registerShortcut('Escape', clearBulk)
		];

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void loadMore();
			},
			{ rootMargin: '600px 0px' }
		);
		if (sentinel) observer.observe(sentinel);

		const onFocus = () => void refresh();
		const onVisibility = () => {
			if (document.visibilityState === 'visible') void refresh();
		};
		const timer = setInterval(() => void refresh(), 60_000);
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			for (const stop of unregister) stop();
			observer.disconnect();
			clearInterval(timer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});
</script>

<ul aria-label={view} class="mx-auto max-w-[896px] pb-24" data-testid="item-list" data-view={view}>
	{#each rows as row, index (row.id)}
		<InboxRow
			item={row}
			selected={index === selectedIndex}
			{bulkMode}
			bulkSelected={bulk.has(row.id)}
			onselect={() => (bulkMode ? toggleBulk(row.id) : select(index))}
			onopen={() => openItem(row.id)}
			ondone={() => void applyTriage('done', [row.id])}
			onpin={() => void applyTriage('pin', [row.id])}
			oninbox={() => void applyTriage('inbox', [row.id])}
			onsnooze={(at: Date) => void applyTriage('snooze', [row.id], at)}
			onbulkstart={() => startBulk(row.id)}
		/>
	{/each}
</ul>
{#if cursor}
	<div bind:this={sentinel} class="mx-auto flex h-10 max-w-[896px] items-center justify-center">
		{#if loading}<span class="text-[11px] text-faint">Loading…</span>{/if}
	</div>
{/if}

{#if bulkMode}
	<div
		class="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-bg px-2 py-1.5 shadow-lg"
		data-testid="bulk-bar"
	>
		<span class="px-2 text-[12px] text-muted">{bulk.size} selected</span>
		<button
			type="button"
			class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-text hover:bg-hover focus:outline-none"
			onclick={() => triageSelection('done')}
		>
			<Icon name="check" size={14} />
			Done
		</button>
		<SnoozeMenu
			id="bulk-snooze-trigger"
			onselect={(at: Date) => void applyTriage('snooze', bulkIds, at)}
			class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-text hover:bg-hover focus:outline-none"
			ariaLabel="Snooze selected"
		>
			<Icon name="clock" size={14} />
			Snooze
		</SnoozeMenu>
		<button
			type="button"
			class="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-text hover:bg-hover focus:outline-none"
			onclick={() => triageSelection('pin')}
		>
			<Icon name="pin" size={14} />
			Pin
		</button>
		<button
			type="button"
			class="h-8 rounded-full px-2.5 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none"
			onclick={clearBulk}
		>
			Cancel
		</button>
	</div>
{/if}
