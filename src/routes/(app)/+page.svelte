<script lang="ts">
	import ItemList from '#lib/components/ItemList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#if data.items.length === 0}
	<div class="mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[18vh] text-center">
		<p class="text-[13px] font-medium text-text">Your inbox is empty.</p>
		<p class="mt-1 max-w-[300px] text-[12px] leading-relaxed text-muted">
			Saved articles and feed items will appear here.
		</p>
	</div>
{:else}
	<ItemList items={data.items} nextCursor={data.nextCursor} view="inbox" />
{/if}
