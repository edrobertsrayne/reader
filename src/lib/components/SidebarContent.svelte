<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import { unsubscribeFromFeed } from '#lib/feed-client.ts';
	import {
		ICON_BUTTON_CLASS,
		MENU_CONTENT_CLASS,
		MENU_ITEM_CLASS,
		OUTLINE_BUTTON_CLASS
	} from '#lib/ui.ts';

	type FeedLink = {
		id: string;
		kind: 'rss' | 'email';
		title: string;
		errorCount: number;
		lastError: string | null;
		faviconUrl: string | null;
	};

	type Props = {
		feeds?: FeedLink[];
		collapsed?: boolean;
		onCollapse: () => void;
		onNavigate?: () => void;
		onSave: () => void;
		onAddFeed: () => void;
		onSignOut: () => void;
	};

	let {
		feeds = [],
		collapsed = false,
		onCollapse,
		onNavigate,
		onSave,
		onAddFeed,
		onSignOut
	}: Props = $props();

	const links = [
		{ href: resolve('/(app)'), path: '/', label: 'Inbox', icon: 'inbox' },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			path: '/saved',
			label: 'Saved',
			icon: 'bookmark'
		},
		{
			href: resolve('/(app)/[view]', { view: 'done' }),
			path: '/done',
			label: 'Done',
			icon: 'check'
		},
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			path: '/pinned',
			label: 'Pinned',
			icon: 'pin'
		},
		{
			href: resolve('/(app)/[view]', { view: 'all' }),
			path: '/all',
			label: 'All',
			icon: 'list'
		}
	];

	async function unsubscribe(feed: FeedLink) {
		const current = page.url.pathname === `/feeds/${feed.id}`;
		if (current) onNavigate?.();
		await unsubscribeFromFeed(feed, { leave: current });
	}
</script>

<div class="flex h-full flex-col">
	<div class="flex h-[52px] shrink-0 items-center px-2" class:justify-center={collapsed}>
		{#if !collapsed}
			<span class="grid size-8 shrink-0 place-items-center"><Logo /></span>
			<span class="flex-1 truncate text-base font-semibold tracking-tight">{APP_NAME}</span>
		{/if}

		<button
			type="button"
			class={ICON_BUTTON_CLASS}
			aria-label={collapsed ? 'Expand sidebar' : 'Close navigation'}
			title={collapsed ? 'Expand sidebar ([)' : 'Close navigation'}
			onclick={onCollapse}
		>
			<Icon name={collapsed ? 'panel-right' : 'panel-left'} size={16} />
		</button>
	</div>

	<nav class="mt-1 px-2" aria-label="Views">
		{#each links as link (link.path)}
			<a
				href={link.href}
				onclick={onNavigate}
				aria-current={page.url.pathname === link.path ? 'page' : undefined}
				class={[
					'flex h-8 items-center gap-2 rounded-md text-base',
					page.url.pathname === link.path
						? 'bg-hover font-medium text-accent'
						: 'text-muted hover:bg-hover hover:text-text',
					collapsed ? 'justify-center' : 'px-2'
				]}
				title={collapsed ? link.label : undefined}
			>
				<Icon name={link.icon} size={16} class="shrink-0" />
				{#if !collapsed}
					<span class="flex-1 truncate">{link.label}</span>
				{/if}
			</a>
		{/each}
	</nav>

	{#if !collapsed}
		<div class="mt-3 grid grid-cols-2 gap-1.5 px-2">
			<button type="button" class={OUTLINE_BUTTON_CLASS} onclick={onSave}>
				<Icon name="plus" size={14} />
				Article
			</button>
			<button type="button" class={OUTLINE_BUTTON_CLASS} onclick={onAddFeed}>
				<Icon name="plus" size={14} />
				Feed
			</button>
		</div>
	{/if}

	{#if !collapsed && feeds.length > 0}
		<nav class="mt-4 min-h-0 flex-1 overflow-y-auto px-2" aria-label="Feeds">
			<p class="px-2 pb-1 section-label">Feeds</p>
			{#each feeds as feed (feed.id)}
				{@const href = resolve('/(app)/feeds/[id]', { id: feed.id })}
				<div class="group relative">
					<a
						{href}
						onclick={onNavigate}
						aria-current={page.url.pathname === `/feeds/${feed.id}` ? 'page' : undefined}
						title={feed.errorCount > 0 ? (feed.lastError ?? 'This feed has errors') : undefined}
						class={[
							'flex h-8 items-center gap-2 rounded-md text-base group-focus-within:pr-8 group-hover:pr-8',
							page.url.pathname === `/feeds/${feed.id}`
								? 'bg-hover font-medium text-accent'
								: 'text-muted hover:bg-hover hover:text-text'
						]}
					>
						<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={16} />
						<span class="flex-1 truncate">{feed.title}</span>
						{#if feed.kind === 'email'}
							<Icon name="mail" size={14} class="shrink-0 text-faint" />
						{/if}
						{#if feed.errorCount > 0}
							<span
								class="grid size-4 shrink-0 place-items-center rounded-full bg-danger text-sm font-bold text-bg"
								data-testid="feed-error"
								aria-label={`${feed.errorCount} errors`}
							>
								!
							</span>
						{/if}
					</a>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							class={[
								ICON_BUTTON_CLASS,
								'absolute top-0 right-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100'
							]}
							aria-label={`Feed options for ${feed.title}`}
							title="Feed options"
							data-testid="sidebar-feed-menu"
						>
							<Icon name="ellipsis" size={16} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content
								align="start"
								sideOffset={4}
								class={[MENU_CONTENT_CLASS, 'w-[200px]']}
							>
								<DropdownMenu.Item
									class={[MENU_ITEM_CLASS, 'text-danger']}
									onSelect={() => void unsubscribe(feed)}
								>
									Unsubscribe
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				</div>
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
				'flex h-8 items-center gap-2 rounded-md text-base text-muted hover:bg-hover hover:text-text',
				collapsed ? 'justify-center' : 'px-2'
			]}
			title={collapsed ? 'Bookmarklet' : 'Save from anywhere'}
		>
			<Icon name="bookmark" size={16} class="shrink-0" />
			{#if !collapsed}<span>Bookmarklet</span>{/if}
		</a>
		<a
			href={resolve('/(app)/settings')}
			onclick={onNavigate}
			aria-current={page.url.pathname === '/settings' ? 'page' : undefined}
			class={[
				'flex h-8 items-center gap-2 rounded-md text-base text-muted hover:bg-hover hover:text-text',
				collapsed ? 'justify-center' : 'px-2'
			]}
			title={collapsed ? 'Settings' : undefined}
		>
			<Icon name="settings" size={16} class="shrink-0" />
			{#if !collapsed}<span>Settings</span>{/if}
		</a>
		<button
			type="button"
			class={[
				'flex h-8 w-full items-center gap-2 rounded-md text-base text-muted hover:bg-hover hover:text-text focus:outline-none',
				collapsed ? 'justify-center' : 'px-2'
			]}
			aria-label="Sign out"
			title={collapsed ? 'Sign out' : undefined}
			onclick={onSignOut}
		>
			<Icon name="sign-out" size={16} class="shrink-0" />
			{#if !collapsed}<span>Sign out</span>{/if}
		</button>
	</div>
</div>
