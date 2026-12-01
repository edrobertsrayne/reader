<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Item } from '#lib/server/db/schema.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import InboxRow from './InboxRow.svelte';

	type Props = {
		items: Item[];
		nextCursor: string | null;
	};

	let { items, nextCursor }: Props = $props();

	let rows = $state<Item[]>(untrack(() => [...items]));
	let cursor = $state<string | null>(untrack(() => nextCursor));
	let loading = $state(false);
	let sentinel: HTMLElement | null = $state(null);
	let selectedId = $state<string | null>(untrack(() => page.url.searchParams.get('sel')));

	const selectedIndex = $derived.by(() => {
		const found = rows.findIndex((row) => row.id === selectedId);
		return found === -1 ? (rows.length > 0 ? 0 : -1) : found;
	});

	function mergedRows(fresh: Item[], existing: Item[]): Item[] {
		const freshIds = new Set(fresh.map((row) => row.id));
		return [...fresh, ...existing.filter((row) => !freshIds.has(row.id))];
	}

	$effect(() => {
		const fresh = items;
		rows = mergedRows(
			fresh,
			untrack(() => rows)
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

	async function loadMore() {
		if (loading || !cursor) return;
		loading = true;

		try {
			const response = await fetch(`/api/items?cursor=${encodeURIComponent(cursor)}`);
			if (!response.ok) return;
			const pageData = (await response.json()) as { items: Item[]; nextCursor: string | null };
			const seen = new Set(rows.map((row) => row.id));
			rows = [...rows, ...pageData.items.filter((row) => !seen.has(row.id))];
			cursor = pageData.nextCursor;
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		const unregisterJ = registerShortcut('j', () =>
			select(Math.min(selectedIndex + 1, rows.length - 1))
		);
		const unregisterK = registerShortcut('k', () => select(Math.max(selectedIndex - 1, 0)));
		const unregisterO = registerShortcut('o', openSelected);
		const unregisterEnter = registerShortcut('Enter', openSelected);

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void loadMore();
			},
			{ rootMargin: '600px 0px' }
		);
		if (sentinel) observer.observe(sentinel);

		return () => {
			unregisterJ();
			unregisterK();
			unregisterO();
			unregisterEnter();
			observer.disconnect();
		};
	});
</script>

<ul aria-label="Inbox" class="mx-auto max-w-[896px] pb-24">
	{#each rows as row, index (row.id)}
		<InboxRow
			item={row}
			selected={index === selectedIndex}
			onselect={() => select(index)}
			onopen={() => openItem(row.id)}
		/>
	{/each}
</ul>
{#if cursor}
	<div bind:this={sentinel} class="mx-auto flex h-10 max-w-[896px] items-center justify-center">
		{#if loading}<span class="text-[11px] text-faint">Loading…</span>{/if}
	</div>
{/if}
