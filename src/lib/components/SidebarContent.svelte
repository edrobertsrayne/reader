<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import type { ViewCounts } from '#lib/server/items.ts';
	import { ICON_BUTTON_CLASS } from '#lib/ui.ts';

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
		feedCounts?: Record<string, number>;
		counts?: ViewCounts;
		collapsed?: boolean;
		onCollapse: () => void;
		onSave: () => void;
		onAddFeed: () => void;
		onPalette: () => void;
		onHelp: () => void;
		onSignOut: () => void;
	};

	let {
		feeds = [],
		feedCounts = {},
		counts = { inbox: 0, saved: 0, done: 0, pinned: 0, all: 0 },
		collapsed = false,
		onCollapse,
		onSave,
		onAddFeed,
		onPalette,
		onHelp,
		onSignOut
	}: Props = $props();

	type ViewLink = {
		href: string;
		path: string;
		label: string;
		icon: string;
		count?: () => number;
	};

	const links: ViewLink[] = [
		{
			href: resolve('/(app)'),
			path: '/',
			label: 'Inbox',
			icon: 'inbox',
			count: () => counts.inbox
		},
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			path: '/saved',
			label: 'Saved',
			icon: 'bookmark',
			count: () => counts.saved
		},
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			path: '/pinned',
			label: 'Pinned',
			icon: 'pin',
			count: () => counts.pinned
		},
		{
			href: resolve('/(app)/[view]', { view: 'done' }),
			path: '/done',
			label: 'Done',
			icon: 'check'
		},
		{
			href: resolve('/(app)/[view]', { view: 'all' }),
			path: '/all',
			label: 'All',
			icon: 'list'
		}
	];

	const rssFeeds = $derived(feeds.filter((feed) => feed.kind === 'rss'));
	const emailFeeds = $derived(feeds.filter((feed) => feed.kind === 'email'));
	const rowClass = 'flex h-7 items-center gap-2.5 rounded-md text-base';
</script>

<div class="flex h-full flex-col">
	<div class={['mb-1.5 flex h-9 shrink-0 items-center gap-1', { 'justify-center': collapsed }]}>
		{#if !collapsed}
			<span class="grid size-5 shrink-0 place-items-center"><Logo size={20} /></span>
			<span class="flex-1 truncate text-base font-semibold tracking-tight">{APP_NAME}</span>
			<button
				type="button"
				class={ICON_BUTTON_CLASS}
				aria-label="Command palette"
				title="Search (Ctrl+/)"
				onclick={onPalette}
			>
				<Icon name="search" size={16} />
			</button>
			<button
				type="button"
				class="grid size-7 shrink-0 place-items-center rounded-md border border-border bg-bg text-text hover:border-muted focus:outline-none focus-visible:border-accent"
				aria-label="Article"
				title="Save article (a)"
				onclick={onSave}
			>
				<Icon name="compose" size={15} />
			</button>
			<button
				type="button"
				class={ICON_BUTTON_CLASS}
				aria-label="Collapse sidebar"
				title="Collapse sidebar ([)"
				onclick={onCollapse}
			>
				<Icon name="panel-left" size={16} />
			</button>
		{:else}
			<button
				type="button"
				class={ICON_BUTTON_CLASS}
				aria-label="Expand sidebar"
				title="Expand sidebar ([)"
				onclick={onCollapse}
			>
				<Icon name="panel-right" size={16} />
			</button>
		{/if}
	</div>

	<nav class="shrink-0 px-2" aria-label="Views">
		{#each links as link (link.path)}
			{@const current = page.url.pathname === link.path}
			<a
				href={link.href}
				aria-label={link.label}
				aria-current={current ? 'page' : undefined}
				class={[
					rowClass,
					current ? 'bg-hover font-medium text-text' : 'text-body hover:bg-hover hover:text-text',
					collapsed ? 'justify-center' : 'px-2'
				]}
				title={collapsed ? link.label : undefined}
			>
				<Icon
					name={link.icon}
					size={16}
					class={current ? 'shrink-0 text-text' : 'shrink-0 text-muted'}
				/>
				{#if !collapsed}
					<span class="flex-1 truncate">{link.label}</span>
					{#if link.count}
						<span class="text-sm text-muted tabular-nums">{link.count()}</span>
					{/if}
				{/if}
			</a>
		{/each}
	</nav>

	<div class="min-h-0 flex-1 overflow-y-auto">
		{#if !collapsed}
			<section aria-labelledby="sidebar-feeds">
				<div class="mt-[18px] flex h-7 items-center gap-1.5 px-2">
					<h2 id="sidebar-feeds" class="section-label">Feeds</h2>
					<Icon name="chevron-down" size={10} class="text-muted" />
					<span class="flex-1"></span>
					<button
						type="button"
						class="grid size-5 place-items-center rounded-sm text-muted hover:bg-hover hover:text-text focus:outline-none"
						aria-label="Feed"
						title="Add feed (Shift+A)"
						onclick={onAddFeed}
					>
						<Icon name="plus" size={14} />
					</button>
				</div>
				{#each rssFeeds as feed (feed.id)}
					{@const href = resolve('/(app)/feeds/[id]', { id: feed.id })}
					{@const count = feedCounts[feed.id] ?? 0}
					<a
						{href}
						aria-current={page.url.pathname === `/feeds/${feed.id}` ? 'page' : undefined}
						title={feed.errorCount > 0 ? (feed.lastError ?? 'This feed has errors') : undefined}
						class={[
							rowClass,
							page.url.pathname === `/feeds/${feed.id}`
								? 'bg-hover font-medium text-text'
								: feed.errorCount > 0
									? 'text-muted hover:bg-hover'
									: 'text-body hover:bg-hover hover:text-text',
							'px-2'
						]}
					>
						<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={16} />
						<span class="min-w-0 flex-1 truncate">{feed.title}</span>
						{#if feed.errorCount > 0}
							<span
								role="img"
								class="size-1.5 shrink-0 rounded-full bg-danger"
								data-testid="feed-error"
								aria-label={`${feed.errorCount} errors`}
								title={feed.lastError ?? 'This feed has errors'}
							></span>
						{/if}
						{#if count > 0}
							<span class="text-sm text-muted tabular-nums">{count}</span>
						{/if}
					</a>
				{/each}
			</section>

			{#if emailFeeds.length > 0}
				<section aria-labelledby="sidebar-newsletters">
					<div class="mt-[18px] flex h-7 items-center gap-1.5 px-2">
						<h2 id="sidebar-newsletters" class="section-label">Newsletters</h2>
						<Icon name="chevron-down" size={10} class="text-muted" />
					</div>
					{#each emailFeeds as feed (feed.id)}
						{@const href = resolve('/(app)/feeds/[id]', { id: feed.id })}
						{@const count = feedCounts[feed.id] ?? 0}
						<a
							{href}
							aria-current={page.url.pathname === `/feeds/${feed.id}` ? 'page' : undefined}
							title={feed.errorCount > 0 ? (feed.lastError ?? 'This feed has errors') : undefined}
							class={[
								rowClass,
								page.url.pathname === `/feeds/${feed.id}`
									? 'bg-hover font-medium text-text'
									: 'text-body hover:bg-hover hover:text-text',
								'px-2'
							]}
						>
							<Icon name="mail" size={16} class="shrink-0 text-muted" />
							<span class="min-w-0 flex-1 truncate">{feed.title}</span>
							{#if feed.errorCount > 0}
								<span
									role="img"
									class="size-1.5 shrink-0 rounded-full bg-danger"
									data-testid="feed-error"
									aria-label={`${feed.errorCount} errors`}
									title={feed.lastError ?? 'This feed has errors'}
								></span>
							{/if}
							{#if count > 0}
								<span class="text-sm text-muted tabular-nums">{count}</span>
							{/if}
						</a>
					{/each}
				</section>
			{/if}
		{/if}
	</div>

	<div class="shrink-0 px-2 pb-1">
		{#if collapsed}
			<a
				href={resolve('/(app)/settings')}
				aria-current={page.url.pathname === '/settings' ? 'page' : undefined}
				class={[rowClass, 'justify-center text-muted hover:bg-hover hover:text-text']}
				title="Settings"
			>
				<Icon name="settings" size={16} class="shrink-0" />
			</a>
			<button
				type="button"
				class={[
					rowClass,
					'w-full justify-center text-muted hover:bg-hover hover:text-text focus:outline-none'
				]}
				aria-label="Keyboard shortcuts"
				title="Shortcuts (?)"
				onclick={onHelp}
			>
				<Icon name="help" size={16} class="shrink-0" />
			</button>
			<button
				type="button"
				class={[
					rowClass,
					'w-full justify-center text-muted hover:bg-hover hover:text-text focus:outline-none'
				]}
				aria-label="Sign out"
				title="Sign out"
				onclick={onSignOut}
			>
				<Icon name="sign-out" size={16} class="shrink-0" />
			</button>
		{:else}
			<div class="flex h-7 items-center">
				<a
					href={resolve('/(app)/settings')}
					aria-current={page.url.pathname === '/settings' ? 'page' : undefined}
					class={[rowClass, 'min-w-0 flex-1 px-2 text-muted hover:bg-hover hover:text-text']}
				>
					<Icon name="settings" size={16} class="shrink-0" />
					<span class="flex-1">Settings</span>
				</a>
				<button
					type="button"
					class="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none"
					aria-label="Sign out"
					title="Sign out"
					onclick={onSignOut}
				>
					<Icon name="sign-out" size={16} />
				</button>
			</div>
			<button
				type="button"
				class={[
					rowClass,
					'w-full px-2 text-muted hover:bg-hover hover:text-text focus:outline-none'
				]}
				aria-label="Keyboard shortcuts"
				onclick={onHelp}
			>
				<Icon name="help" size={16} class="shrink-0" />
				<span class="flex-1 text-left">Shortcuts</span>
				<span
					class="inline-grid h-[18px] min-w-[18px] place-items-center rounded-sm border border-border bg-kbd px-1 font-mono text-sm text-muted"
				>
					?
				</span>
			</button>
		{/if}
	</div>
</div>
