<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	import SaveDialog from './SaveDialog.svelte';
	import { APP_NAME } from '#lib/app-name.ts';

	type FeedLink = { id: string; title: string; faviconUrl: string | null };

	type Props = {
		feeds?: FeedLink[];
		/** When given, the frame opens its own Save dialog instead of this rail owning one. */
		onSave?: () => void;
	};

	let { feeds = [], onSave }: Props = $props();

	let saveOpen = $state(false);

	const links = [
		{ href: resolve('/(app)'), path: '/', label: 'Inbox', icon: 'inbox' },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			path: '/saved',
			label: 'Saved',
			icon: 'bookmark'
		},
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			path: '/pinned',
			label: 'Pinned',
			icon: 'pin'
		},
		{
			href: resolve('/(app)/[view]', { view: 'done' }),
			path: '/done',
			label: 'Done',
			icon: 'check'
		},
		{ href: resolve('/(app)/search'), path: '/search', label: 'Search', icon: 'search' }
	];
	const railItemClass = 'grid size-11 place-items-center rounded-lg';
</script>

<nav
	aria-label="Main"
	class="flex w-16 shrink-0 flex-col items-center gap-1 pt-1"
	data-testid="split-rail"
>
	<span class="mb-2 grid size-8 place-items-center" title={APP_NAME}><Logo size={22} /></span>

	{#each links as link (link.label)}
		{@const current =
			page.url.pathname === link.path ||
			(link.path === '/' && page.url.pathname.startsWith('/item/'))}
		<a
			href={link.href}
			aria-label={link.label}
			aria-current={current ? 'page' : undefined}
			title={link.label}
			class={[
				railItemClass,
				current ? 'bg-hover text-text' : 'text-muted hover:bg-hover hover:text-text'
			]}
		>
			<Icon name={link.icon} size={20} />
		</a>
	{/each}

	{#if feeds.length > 0}
		<span class="my-2 h-px w-6 bg-border" aria-hidden="true"></span>
		<div class="flex min-h-0 flex-col items-center gap-1 overflow-y-auto">
			{#each feeds as feed (feed.id)}
				<a
					href={resolve('/(app)/feeds/[id]', { id: feed.id })}
					aria-label={feed.title}
					title={feed.title}
					class="grid size-11 place-items-center rounded-lg hover:bg-hover"
				>
					<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={20} />
				</a>
			{/each}
		</div>
	{/if}

	<span class="flex-1"></span>

	<button
		type="button"
		class={[railItemClass, 'border border-border text-text hover:border-muted']}
		aria-label="Save article"
		title="Save article (a)"
		onclick={() => (onSave ? onSave() : (saveOpen = true))}
	>
		<Icon name="plus" size={20} />
	</button>
</nav>

{#if !onSave}
	<SaveDialog bind:open={saveOpen} />
{/if}
