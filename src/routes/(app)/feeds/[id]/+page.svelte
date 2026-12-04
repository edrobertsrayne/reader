<script lang="ts">
	import FeedIcon from '#lib/components/FeedIcon.svelte';
	import FeedMenu from '#lib/components/FeedMenu.svelte';
	import ItemList from '#lib/components/ItemList.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const autoDone = $derived(
		data.feed.autoDoneDays === null
			? 'Auto-done is off'
			: `Auto-done after ${data.feed.autoDoneDays} days`
	);
</script>

<div class="flex min-h-0 flex-1 flex-col px-5 pt-5" data-testid="feed-page">
	<div class="flex shrink-0 items-center gap-3">
		<FeedIcon name={data.feed.title} faviconUrl={data.feed.faviconUrl} size={24} />
		<div class="min-w-0 flex-1">
			<h2 class="truncate text-md font-semibold text-text">{data.feed.title}</h2>
			<p class="text-sm text-muted">
				{autoDone} · {data.items.length}{data.nextCursor ? '+' : ''} items
				{#if data.feed.errorCount > 0}
					· <span class="text-accent">{data.feed.errorCount} errors</span>
				{/if}
			</p>
		</div>
		<FeedMenu feed={data.feed} />
	</div>

	{#if data.items.length === 0}
		<div class="flex flex-col items-center pt-[16vh] text-center">
			<p class="text-base font-medium text-text">No items from this feed yet.</p>
			<p class="mt-1 max-w-[300px] text-base leading-relaxed text-muted">
				New posts will land in your inbox and appear here too.
			</p>
		</div>
	{:else}
		<div class="mt-4 min-h-0 flex-1">
			<ItemList
				items={data.items}
				nextCursor={data.nextCursor}
				view="all"
				feedId={data.feed.id}
				showHeader={false}
				timezone={data.settings.timezone}
			/>
		</div>
	{/if}
</div>
