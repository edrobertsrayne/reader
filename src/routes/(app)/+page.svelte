<script lang="ts">
	import ItemList from '#lib/components/ItemList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<ItemList
	items={data.items}
	nextCursor={data.nextCursor}
	view="inbox"
	filter={data.filter}
	counts={data.counts}
	timezone={data.settings.timezone}
	emptyTitle="Your inbox is empty."
	emptyBody="Saved articles and feed items will appear here."
/>
