<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import FeedIcon from '#lib/components/FeedIcon.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import { OUTLINE_BUTTON_CLASS } from '#lib/ui.ts';
	import { getShell, hasShell } from '#lib/shell.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const shell = hasShell() ? getShell() : null;
	const rssFeeds = $derived(data.feeds.filter((feed) => feed.kind === 'rss'));
	const emailFeeds = $derived(data.feeds.filter((feed) => feed.kind === 'email'));

	type LibraryView = { href: string; label: string; icon: string; count?: () => number };
	const views: LibraryView[] = [
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			label: 'Pinned',
			icon: 'pin',
			count: () => data.viewCounts.pinned
		},
		{ href: resolve('/(app)/[view]', { view: 'done' }), label: 'Done', icon: 'check' },
		{ href: resolve('/(app)/[view]', { view: 'all' }), label: 'All', icon: 'list' }
	];

	onMount(() => {
		const wide = window.matchMedia('(min-width: 1024px)');
		const leave = () => {
			if (wide.matches) void goto(resolve('/(app)'), { replace: true });
		};
		leave();
		wide.addEventListener('change', leave);

		return () => wide.removeEventListener('change', leave);
	});
</script>

<svelte:head>
	<title>Library · {APP_NAME}</title>
</svelte:head>

<div class="px-4 pt-[max(env(safe-area-inset-top),54px)] pb-6">
	<header class="flex h-16 items-center gap-1">
		<h1 class="flex-1 text-xl font-semibold tracking-tight">Library</h1>
		<a
			href={resolve('/(app)/settings')}
			class="grid size-11 place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
			aria-label="Settings"
			title="Settings"
		>
			<Icon name="settings" size={20} />
		</a>
	</header>

	<div class="overflow-hidden rounded-xl border border-border bg-raised">
		{#each views as view (view.label)}
			<a
				href={view.href}
				class="flex h-12 items-center gap-3 border-b border-soft px-3.5 text-md text-text last:border-0"
			>
				<Icon name={view.icon} size={20} class="shrink-0 text-muted" />
				<span class="flex-1">{view.label}</span>
				{#if view.count}
					<span class="text-base text-muted tabular-nums">{view.count()}</span>
				{/if}
				<Icon name="chevron-right" size={16} class="shrink-0 text-faint" />
			</a>
		{/each}
	</div>

	<div class="mt-3.5 flex items-center gap-2 px-1">
		<h2 class="flex-1 section-label">Feeds</h2>
		<button
			type="button"
			class={[OUTLINE_BUTTON_CLASS, 'h-8 rounded-full px-3 text-sm']}
			onclick={() => shell?.openAddFeed()}
		>
			<Icon name="plus" size={14} />
			Add feed
		</button>
	</div>

	<div class="mt-1 overflow-hidden rounded-xl border border-border bg-raised">
		{#each rssFeeds as feed (feed.id)}
			{@const count = data.feedCounts[feed.id] ?? 0}
			<a
				href={resolve('/(app)/feeds/[id]', { id: feed.id })}
				class="flex min-h-12 items-center gap-3 border-b border-soft px-3.5 py-1.5 last:border-0"
			>
				<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={20} />
				<span class="flex min-w-0 flex-1 flex-col">
					<span class={['truncate text-md', feed.errorCount > 0 ? 'text-muted' : 'text-text']}>
						{feed.title}
					</span>
					{#if feed.errorCount > 0}
						<span class="truncate text-sm text-danger">
							{feed.lastError ?? 'Last fetch failed'}
						</span>
					{/if}
				</span>
				{#if count > 0}
					<span class="text-base text-muted tabular-nums">{count}</span>
				{/if}
			</a>
		{/each}
		{#if rssFeeds.length === 0}
			<p class="px-3.5 py-3 text-base text-muted">No feeds yet.</p>
		{/if}
	</div>

	<h2 class="mt-3.5 flex h-11 items-center px-1 section-label">Newsletters</h2>
	<div class="overflow-hidden rounded-xl border border-border bg-raised">
		{#each emailFeeds as feed (feed.id)}
			{@const count = data.feedCounts[feed.id] ?? 0}
			<a
				href={resolve('/(app)/feeds/[id]', { id: feed.id })}
				class="flex h-12 items-center gap-3 border-b border-soft px-3.5 last:border-0"
			>
				<Icon name="mail" size={20} class="shrink-0 text-muted" />
				<span class="min-w-0 flex-1 truncate text-md">{feed.title}</span>
				{#if count > 0}
					<span class="text-base text-muted tabular-nums">{count}</span>
				{/if}
			</a>
		{/each}
		{#if emailFeeds.length === 0}
			<p class="px-3.5 py-3 text-base text-muted">No newsletters yet.</p>
		{/if}
	</div>
</div>
