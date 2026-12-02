<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';

	type FeedLink = {
		id: string;
		title: string;
		errorCount: number;
		lastError: string | null;
		faviconUrl: string | null;
	};

	type Props = {
		email: string;
		feeds?: FeedLink[];
		collapsed?: boolean;
		onCollapse: () => void;
		onNavigate?: () => void;
		onSave: () => void;
		onAddFeed: () => void;
		onSignOut: () => void;
	};

	let {
		email,
		feeds = [],
		collapsed = false,
		onCollapse,
		onNavigate,
		onSave,
		onAddFeed,
		onSignOut
	}: Props = $props();

	const links = [
		{ href: resolve('/(app)'), path: '/', label: 'Inbox', kbd: 'g i', icon: 'inbox' },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			path: '/saved',
			label: 'Saved',
			kbd: 'g s',
			icon: 'bookmark'
		},
		{
			href: resolve('/(app)/[view]', { view: 'done' }),
			path: '/done',
			label: 'Done',
			kbd: 'g d',
			icon: 'check'
		},
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			path: '/pinned',
			label: 'Pinned',
			kbd: 'g p',
			icon: 'pin'
		},
		{
			href: resolve('/(app)/[view]', { view: 'all' }),
			path: '/all',
			label: 'All',
			kbd: 'g a',
			icon: 'list'
		}
	];
</script>

<div class="flex h-full flex-col">
	<div class="flex h-[52px] shrink-0 items-center px-2" class:justify-center={collapsed}>
		{#if !collapsed}
			<span
				class="grid h-8 w-8 shrink-0 place-items-center text-[17px] text-accent"
				aria-hidden="true"
			>
				◐
			</span>
			<span class="flex-1 truncate text-[13px] font-semibold tracking-tight">reader</span>
		{/if}

		<button
			type="button"
			class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none"
			aria-label={collapsed ? 'Expand sidebar' : 'Close navigation'}
			title={collapsed ? 'Expand sidebar ([)' : 'Close navigation'}
			onclick={onCollapse}
		>
			<Icon name={collapsed ? 'panel-right' : 'panel-left'} size={15} />
		</button>
	</div>

	<nav class="mt-1 px-2" aria-label="Views">
		{#each links as link (link.path)}
			<a
				href={link.href}
				onclick={onNavigate}
				aria-current={page.url.pathname === link.path ? 'page' : undefined}
				class={[
					'flex h-8 items-center gap-2 rounded-md text-[13px]',
					page.url.pathname === link.path
						? 'bg-hover font-medium text-accent'
						: 'text-muted hover:bg-hover hover:text-text',
					collapsed && 'justify-center px-0'
				]}
				title={collapsed ? link.label : undefined}
			>
				<Icon name={link.icon} size={16} class="shrink-0" />
				{#if !collapsed}
					<span class="flex-1 truncate">{link.label}</span>
					<kbd>{link.kbd}</kbd>
				{/if}
			</a>
		{/each}
	</nav>

	{#if !collapsed}
		<div class="mt-3 space-y-1.5 px-2">
			<button
				type="button"
				class="h-8 w-full rounded-md border border-border bg-bg text-[12px] font-medium text-body hover:border-muted focus:outline-none"
				onclick={onSave}
			>
				+ Article
			</button>
			<button
				type="button"
				class="h-8 w-full rounded-md border border-border bg-bg text-[12px] font-medium text-body hover:border-muted focus:outline-none"
				onclick={onAddFeed}
			>
				+ Feed
			</button>
		</div>
	{/if}

	{#if !collapsed && feeds.length > 0}
		<nav class="mt-4 min-h-0 flex-1 overflow-y-auto px-2" aria-label="Feeds">
			<p class="px-2 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">Feeds</p>
			{#each feeds as feed (feed.id)}
				{@const href = resolve('/(app)/feeds/[id]', { id: feed.id })}
				<a
					{href}
					onclick={onNavigate}
					aria-current={page.url.pathname === `/feeds/${feed.id}` ? 'page' : undefined}
					title={feed.errorCount > 0 ? (feed.lastError ?? 'This feed has errors') : undefined}
					class={[
						'flex h-8 items-center gap-2 rounded-md px-1 text-[13px]',
						page.url.pathname === `/feeds/${feed.id}`
							? 'bg-hover font-medium text-accent'
							: 'text-muted hover:bg-hover hover:text-text'
					]}
				>
					<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={16} />
					<span class="flex-1 truncate">{feed.title}</span>
					{#if feed.errorCount > 0}
						<span
							class="grid size-4 shrink-0 place-items-center rounded-full bg-accent text-[9px] font-bold text-bg"
							data-testid="feed-error"
							aria-label={`${feed.errorCount} errors`}
						>
							!
						</span>
					{/if}
				</a>
			{/each}
		</nav>
	{:else}
		<div class="flex-1"></div>
	{/if}

	<div class="mt-auto border-t border-border p-2">
		<a
			href={resolve('/(app)/bookmarklet')}
			onclick={onNavigate}
			aria-current={page.url.pathname === '/bookmarklet' ? 'page' : undefined}
			class={[
				'flex h-8 items-center gap-2 rounded-md text-[12px] text-muted hover:bg-hover hover:text-text',
				collapsed && 'justify-center px-0'
			]}
			title={collapsed ? 'Bookmarklet' : 'Save from anywhere'}
		>
			<Icon name="bookmark" size={15} class="shrink-0" />
			{#if !collapsed}<span>Bookmarklet</span>{/if}
		</a>
		<a
			href={resolve('/(app)/settings')}
			onclick={onNavigate}
			aria-current={page.url.pathname === '/settings' ? 'page' : undefined}
			class={[
				'flex h-8 items-center gap-2 rounded-md text-[12px] text-muted hover:bg-hover hover:text-text',
				collapsed && 'justify-center px-0'
			]}
			title={collapsed ? 'Settings' : undefined}
		>
			<Icon name="settings" size={15} class="shrink-0" />
			{#if !collapsed}<span>Settings</span>{/if}
		</a>
		{#if !collapsed}
			<p class="truncate px-2 pt-2 pb-1 text-[11px] text-muted" title={email}>{email}</p>
		{/if}
		<button
			type="button"
			class={[
				'flex h-8 w-full items-center gap-2 rounded-md text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none',
				collapsed ? 'justify-center px-0' : 'px-2'
			]}
			aria-label="Sign out"
			title={collapsed ? 'Sign out' : undefined}
			onclick={onSignOut}
		>
			<Icon name="sign-out" size={15} class="shrink-0" />
			{#if !collapsed}<span>Sign out</span>{/if}
		</button>
	</div>
</div>
