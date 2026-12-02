<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Command, Dialog } from 'bits-ui';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import { registerShortcut } from '#lib/keyboard.ts';
	import {
		COMMAND_GROUP_CLASS,
		COMMAND_INPUT_CLASS,
		COMMAND_ITEM_CLASS,
		DIALOG_CLASS
	} from '#lib/ui.ts';

	type FeedLink = { id: string; title: string; faviconUrl: string | null };

	type Props = {
		open?: boolean;
		feeds?: FeedLink[];
		onSave: () => void;
		onAddFeed: () => void;
		onToggleTheme: () => void;
		onHelp: () => void;
		onToggleSidebar?: () => void;
		onSignOut?: () => void;
	};

	let {
		open = $bindable(false),
		feeds = [],
		onSave,
		onAddFeed,
		onToggleTheme,
		onHelp,
		onToggleSidebar,
		onSignOut
	}: Props = $props();

	const views = [
		{ href: resolve('/(app)'), label: 'Inbox', kbd: 'g i', icon: 'inbox' },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			label: 'Saved',
			kbd: 'g s',
			icon: 'bookmark'
		},
		{ href: resolve('/(app)/[view]', { view: 'done' }), label: 'Done', kbd: 'g d', icon: 'check' },
		{
			href: resolve('/(app)/[view]', { view: 'pinned' }),
			label: 'Pinned',
			kbd: 'g p',
			icon: 'pin'
		},
		{ href: resolve('/(app)/[view]', { view: 'all' }), label: 'All', kbd: 'g a', icon: 'list' },
		{ href: resolve('/(app)/search'), label: 'Search', kbd: '/', icon: 'search' },
		{ href: resolve('/(app)/bookmarklet'), label: 'Bookmarklet', kbd: '', icon: 'bookmark' },
		{ href: resolve('/(app)/settings'), label: 'Settings', kbd: '', icon: 'settings' }
	];

	type Action = { label: string; kbd: string; icon: string; keywords: string[]; run: () => void };

	const actions = $derived(
		[
			{ label: 'Save an article', kbd: 'a', icon: 'plus', keywords: ['add', 'url'], run: onSave },
			{
				label: 'Add a feed',
				kbd: 'shift+a',
				icon: 'plus',
				keywords: ['rss', 'subscribe'],
				run: onAddFeed
			},
			{
				label: 'Toggle theme',
				kbd: 't',
				icon: 'theme',
				keywords: ['dark', 'light'],
				run: onToggleTheme
			},
			onToggleSidebar && {
				label: 'Toggle sidebar',
				kbd: '[',
				icon: 'panel-left',
				keywords: ['collapse', 'expand'],
				run: onToggleSidebar
			},
			{
				label: 'Keyboard shortcuts',
				kbd: '?',
				icon: 'info',
				keywords: ['help', 'keys'],
				run: onHelp
			},
			onSignOut && {
				label: 'Sign out',
				kbd: '',
				icon: 'sign-out',
				keywords: ['log out'],
				run: onSignOut
			}
		].filter((action): action is Action => Boolean(action))
	);

	/** Closes the palette first so the next dialog or page gets focus, not the palette's trigger. */
	async function choose(run: () => void) {
		open = false;
		await tick();
		run();
	}

	onMount(() => registerShortcut('mod+k', () => (open = !open)));
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-[15%] left-1/2 z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden focus:outline-none'
			]}
		>
			<Dialog.Title class="sr-only">Command palette</Dialog.Title>
			<Dialog.Description class="sr-only">
				Type to filter, use the arrow keys to move and Enter to run a command.
			</Dialog.Description>

			<Command.Root label="Command palette" loop>
				<div class="flex items-center gap-2 border-b border-border px-3 py-1.5">
					<Icon name="search" size={16} class="shrink-0 text-muted" />
					<Command.Input class={COMMAND_INPUT_CLASS} placeholder="Type a command or search…" />
				</div>
				<Command.List class="max-h-[min(360px,60vh)] overflow-y-auto p-1">
					<Command.Viewport>
						<Command.Empty class="px-2 py-6 text-center text-base text-muted">
							No matching commands.
						</Command.Empty>

						<Command.Group value="Go to">
							<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Go to</Command.GroupHeading>
							<Command.GroupItems>
								{#each views as view (view.href)}
									<Command.Item
										class={COMMAND_ITEM_CLASS}
										value={`go ${view.label}`}
										keywords={['go', 'view']}
										onSelect={() => choose(() => void goto(view.href))}
									>
										<Icon name={view.icon} size={16} class="shrink-0 text-muted" />
										<span class="flex-1 truncate">{view.label}</span>
										{#if view.kbd}<kbd>{view.kbd}</kbd>{/if}
									</Command.Item>
								{/each}
							</Command.GroupItems>
						</Command.Group>

						{#if feeds.length > 0}
							<Command.Group value="Feeds">
								<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Feeds</Command.GroupHeading>
								<Command.GroupItems>
									{#each feeds as feed (feed.id)}
										<Command.Item
											class={COMMAND_ITEM_CLASS}
											value={`feed ${feed.id}`}
											keywords={[feed.title, 'feed']}
											onSelect={() =>
												choose(() => void goto(resolve('/(app)/feeds/[id]', { id: feed.id })))}
										>
											<FeedIcon name={feed.title} faviconUrl={feed.faviconUrl} size={16} />
											<span class="flex-1 truncate">{feed.title}</span>
										</Command.Item>
									{/each}
								</Command.GroupItems>
							</Command.Group>
						{/if}

						<Command.Group value="Actions">
							<Command.GroupHeading class={COMMAND_GROUP_CLASS}>Actions</Command.GroupHeading>
							<Command.GroupItems>
								{#each actions as action (action.label)}
									<Command.Item
										class={COMMAND_ITEM_CLASS}
										value={action.label}
										keywords={action.keywords}
										onSelect={() => choose(action.run)}
									>
										<Icon name={action.icon} size={16} class="shrink-0 text-muted" />
										<span class="flex-1 truncate">{action.label}</span>
										{#if action.kbd}<kbd>{action.kbd}</kbd>{/if}
									</Command.Item>
								{/each}
							</Command.GroupItems>
						</Command.Group>
					</Command.Viewport>
				</Command.List>
			</Command.Root>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
