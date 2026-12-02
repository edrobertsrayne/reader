<script lang="ts">
	import ItemList from '#lib/components/ItemList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const copy = $derived(
		{
			inbox: ['Your inbox is empty.', 'Saved articles and feed items will appear here.'],
			saved: ['No saved articles yet.', 'Articles you save appear here, in every state.'],
			done: ['Nothing done yet.', 'Articles you finish land here, newest first.'],
			pinned: ['Nothing pinned.', 'Press p on an item to keep it easy to find.'],
			all: ['Nothing here yet.', 'Save an article or add a feed to get started.']
		}[data.view] ?? ['Nothing here yet.', '']
	);
</script>

{#if data.items.length === 0}
	<div class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[18vh] text-center">
		<p class="text-[13px] font-medium text-text">{copy[0]}</p>
		<p class="mt-1 max-w-[300px] text-[12px] leading-relaxed text-muted">{copy[1]}</p>
	</div>
{:else}
	<ItemList items={data.items} nextCursor={data.nextCursor} view={data.view} />
{/if}
