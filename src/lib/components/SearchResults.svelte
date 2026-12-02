<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { OPEN_SEARCH_RESULT_EVENT } from '#lib/search-box.ts';
	import { showUndoToast, triage, triageMessage, type TriageAction } from '#lib/triage-client.ts';
	import type { SearchHit } from '#lib/server/search.ts';
	import InboxRow from './InboxRow.svelte';

	type Props = {
		query: string;
		hits: SearchHit[];
		nextCursor: string | null;
		onclose: () => void;
	};

	let { query, hits, nextCursor, onclose }: Props = $props();

	let loadedQuery = untrack(() => query);
	let results = $state<SearchHit[]>(untrack(() => hits));
	let cursor = $state<string | null>(untrack(() => nextCursor));
	let selectedId = $state<string | null>(
		untrack(() => page.url.searchParams.get('sel') ?? hits[0]?.item.id ?? null)
	);
	let loadingMore = $state(false);

	const selectedIndex = $derived.by(() => {
		const found = results.findIndex((hit) => hit.item.id === selectedId);
		return found === -1 ? (results.length > 0 ? 0 : -1) : found;
	});

	$effect(() => {
		const incoming = hits;
		const incomingCursor = nextCursor;
		const incomingQuery = query;

		untrack(() => {
			if (incomingQuery !== loadedQuery) {
				loadedQuery = incomingQuery;
				results = incoming;
				cursor = incomingCursor;
				selectedId = page.url.searchParams.get('sel') ?? incoming[0]?.item.id ?? null;
				return;
			}

			results = incoming;
			cursor = incomingCursor;
			if (selectedId && !incoming.some((hit) => hit.item.id === selectedId)) {
				selectedId = incoming[0]?.item.id ?? null;
			}
		});
	});

	function updateSelectionUrl(id: string) {
		const url = new URL(page.url.href);
		url.searchParams.set('sel', id);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route selection update
		void replaceState(url, page.state);
	}

	function select(index: number) {
		const hit = results[index];
		if (!hit) return;

		selectedId = hit.item.id;
		updateSelectionUrl(hit.item.id);
		void tick().then(() => {
			document
				.querySelector(`[data-item-id="${hit.item.id}"]`)
				?.scrollIntoView({ block: 'nearest' });
		});
	}

	function openItem(id: string) {
		selectedId = id;
		updateSelectionUrl(id);

		const from = new URL(page.url.href);
		from.searchParams.set('sel', id);
		const returnTo = from.pathname + from.search;
		const target = resolve('/(reader)/item/[id]', { id });

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus a query
		void goto(`${target}?from=${encodeURIComponent(returnTo)}`, { state: page.state });
	}

	function openSelected() {
		const hit = results[selectedIndex];
		if (hit) openItem(hit.item.id);
	}

	async function applyTriage(action: TriageAction, ids: string[], until?: Date) {
		if (ids.length === 0) return;

		const result = await triage(action, ids, until);
		if (!result?.undoToken) return;

		showUndoToast(triageMessage(action, result.changed, until, result.pinned), result.undoToken);

		const targets = new Set(ids);
		const at = new Date();
		results = results.map((hit) => {
			if (!targets.has(hit.item.id)) return hit;

			switch (action) {
				case 'done':
					return {
						...hit,
						item: {
							...hit.item,
							state: 'done' as const,
							doneReason: 'manual',
							doneAt: at,
							snoozeUntil: null
						}
					};
				case 'snooze':
					return {
						...hit,
						item: {
							...hit.item,
							state: 'snoozed' as const,
							snoozeUntil: until ?? null,
							doneReason: null,
							doneAt: null
						}
					};
				case 'inbox':
					return {
						...hit,
						item: {
							...hit.item,
							state: 'inbox' as const,
							snoozeUntil: null,
							doneReason: null,
							doneAt: null,
							enteredInboxAt: at
						}
					};
				case 'pin':
					return { ...hit, item: { ...hit.item, pinned: result.pinned ?? !hit.item.pinned } };
			}
		});

		await invalidateAll();
	}

	function triageSelected(action: TriageAction) {
		if (selectedId) void applyTriage(action, [selectedId]);
	}

	function openSnooze() {
		if (!selectedId) return;

		const row = document.querySelector<HTMLElement>(`[data-item-id="${selectedId}"]`);
		row?.querySelector('button')?.focus();
		const trigger = document.getElementById(`snooze-${selectedId}`);
		trigger?.focus();
		trigger?.click();
	}

	async function loadMore() {
		if (loadingMore || !cursor) return;
		loadingMore = true;

		try {
			const response = await fetch(
				`/api/search?q=${encodeURIComponent(query)}&cursor=${encodeURIComponent(cursor)}`
			);
			if (!response.ok) return;

			const pageData = (await response.json()) as {
				hits: SearchHit[];
				nextCursor: string | null;
			};
			const seen = new Set(results.map((hit) => hit.item.id));
			results = [...results, ...pageData.hits.filter((hit) => !seen.has(hit.item.id))];
			cursor = pageData.nextCursor;
		} finally {
			loadingMore = false;
		}
	}

	onMount(() => {
		const unregister = [
			registerShortcut('j', () => select(Math.min(selectedIndex + 1, results.length - 1))),
			registerShortcut('k', () => select(Math.max(selectedIndex - 1, 0))),
			registerShortcut('o', openSelected),
			registerShortcut('Enter', openSelected),
			registerShortcut('e', () => triageSelected('done')),
			registerShortcut('p', () => triageSelected('pin')),
			registerShortcut('b', openSnooze),
			registerShortcut('Escape', onclose)
		];

		window.addEventListener(OPEN_SEARCH_RESULT_EVENT, openSelected);

		return () => {
			for (const stop of unregister) stop();
			window.removeEventListener(OPEN_SEARCH_RESULT_EVENT, openSelected);
		};
	});
</script>

<ul aria-label="Search results" class="mx-auto max-w-[896px] pb-24" data-testid="search-results">
	{#each results as hit, index (hit.item.id)}
		<InboxRow
			item={hit.item}
			selected={index === selectedIndex}
			bulkMode={false}
			bulkSelected={false}
			titleHtml={hit.titleHtml}
			snippetHtml={hit.snippetHtml}
			showState
			onselect={() => select(index)}
			onopen={() => openItem(hit.item.id)}
			ondone={() => void applyTriage('done', [hit.item.id])}
			onpin={() => void applyTriage('pin', [hit.item.id])}
			oninbox={() => void applyTriage('inbox', [hit.item.id])}
			onsnooze={(at: Date) => void applyTriage('snooze', [hit.item.id], at)}
		/>
	{/each}
</ul>

{#if cursor}
	<div class="mx-auto flex max-w-[896px] justify-center pb-8">
		<button
			type="button"
			class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-50"
			disabled={loadingMore}
			onclick={() => void loadMore()}
		>
			{loadingMore ? 'Loading…' : 'More results'}
		</button>
	</div>
{/if}
