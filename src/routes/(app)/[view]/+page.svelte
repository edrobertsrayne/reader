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

<ItemList
	items={data.items}
	nextCursor={data.nextCursor}
	view={data.view}
	filter={data.filter}
	counts={data.counts}
	timezone={data.settings.timezone}
	emptyTitle={copy[0]}
	emptyBody={copy[1]}
/>
