<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import SearchResults from '#lib/components/SearchResults.svelte';
	import { FOCUS_SEARCH_EVENT, openSelectedSearchResult } from '#lib/search-box.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let input = $state<HTMLInputElement | null>(null);
	let query = $state(untrack(() => data.query));
	let focused = $state(false);
	let searching = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sequence = 0;

	$effect(() => {
		const loaded = data.query;
		untrack(() => {
			if (!focused && query !== loaded) query = loaded;
		});
	});

	function closeSearch() {
		const from = page.state.searchFrom;
		const target =
			from && from.startsWith('/') && !from.startsWith('//') ? from : resolve('/(app)');

		// When search is still the last entry pushed, going back restores the previous view exactly
		// (selection, scroll and query) without adding a duplicate history entry.
		if (from && page.state.searchDepth === history.length) {
			history.back();
			return;
		}

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `from` is a runtime view
		void goto(target, { reset: false });
	}

	async function applyQuery() {
		const trimmed = query.trim();
		const current = page.url.searchParams.get('q') ?? '';
		if (trimmed === current) {
			searching = false;
			return;
		}

		const mine = ++sequence;
		const url = new URL(page.url.href);
		if (trimmed) url.searchParams.set('q', trimmed);
		else url.searchParams.delete('q');
		url.searchParams.delete('sel');
		url.searchParams.delete('cursor');

		try {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- same-route query update
			await goto(url, {
				replace: true,
				reset: false,
				state: page.state,
				persistState: true
			});
		} catch {
			// A newer keystroke superseded this navigation.
		} finally {
			if (mine === sequence) searching = false;
		}
	}

	function schedule() {
		clearTimeout(timer);
		searching = true;
		timer = setTimeout(() => void applyQuery(), 220);
	}

	function onInputKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			closeSearch();
			return;
		}

		if (event.key !== 'Enter') return;

		event.preventDefault();
		clearTimeout(timer);

		const trimmed = query.trim();
		const loaded = page.url.searchParams.get('q') ?? '';
		if (trimmed === loaded && data.hits.length > 0) {
			openSelectedSearchResult();
			return;
		}

		void applyQuery();
	}

	onMount(() => {
		input?.focus();

		const focus = () => {
			input?.focus();
			input?.select();
		};
		window.addEventListener(FOCUS_SEARCH_EVENT, focus);

		return () => {
			window.removeEventListener(FOCUS_SEARCH_EVENT, focus);
			clearTimeout(timer);
		};
	});
</script>

<svelte:head>
	<title>Search · {APP_NAME}</title>
</svelte:head>

<div class="px-5 pt-4">
	<h1 class="mb-3 text-lg font-semibold tracking-tight">Search</h1>
	<label for="search-input" class="sr-only">Search</label>
	<div
		class="flex h-10 items-center gap-2 rounded-lg border border-border bg-bg px-3 focus-within:border-accent"
	>
		<Icon name="search" size={16} class="shrink-0 text-muted" />
		<input
			id="search-input"
			bind:this={input}
			bind:value={query}
			type="search"
			autocomplete="off"
			spellcheck="false"
			placeholder="Search titles, authors, sites and text"
			class="h-full min-w-0 flex-1 bg-transparent text-base text-text placeholder:text-faint focus:outline-none"
			oninput={schedule}
			onkeydown={onInputKeydown}
			onfocus={() => (focused = true)}
			onblur={() => (focused = false)}
			data-testid="search-input"
		/>
		{#if searching}
			<span class="shrink-0 text-sm text-faint">Searching…</span>
		{/if}
	</div>
	<p class="mt-2 text-sm text-faint">
		{#if data.query.trim()}
			{data.hits.length}
			{data.hits.length === 1 ? 'result' : 'results'} · Enter opens · Esc goes back
		{:else}
			Search across every item, in every state, including article text.
		{/if}
	</p>
</div>

{#if !data.query.trim()}
	<div class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[14vh] text-center">
		<p class="text-base font-medium text-text">Search all your articles.</p>
		<p class="mt-1 max-w-[320px] text-base leading-relaxed text-muted">
			Titles, authors, site names and full article text. Quotes keep a phrase exact.
		</p>
	</div>
{:else if !searching && data.hits.length === 0}
	<div
		class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[14vh] text-center"
		data-testid="search-empty"
	>
		<p class="text-base font-medium text-text">No results for “{data.query}”.</p>
		<p class="mt-1 max-w-[320px] text-base leading-relaxed text-muted">
			Try fewer words, or a phrase in quotes.
		</p>
	</div>
{:else if data.hits.length > 0}
	<SearchResults
		query={data.query}
		hits={data.hits}
		nextCursor={data.nextCursor}
		onclose={closeSearch}
	/>
{/if}
