<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import SidebarContent from '#lib/components/SidebarContent.svelte';
	import SplitRail from '#lib/components/SplitRail.svelte';
	import GlobalShortcuts from '#lib/components/GlobalShortcuts.svelte';
	import { authClient } from '#lib/auth-client.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { setShell } from '#lib/shell.ts';
	import { toggleTheme as toggleThemeClass } from '#lib/theme.ts';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import SaveDialog from '#lib/components/SaveDialog.svelte';
	import ClipboardPrompt from '#lib/components/ClipboardPrompt.svelte';
	import AddFeedDialog from '#lib/components/AddFeedDialog.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let sidebarOpen = $state(untrack(() => data.settings.sidebarOpen));
	let saveOpen = $state(false);
	let addFeedOpen = $state(false);
	let helpOpen = $state(false);
	let paletteOpen = $state(false);
	let bulkActive = $state(false);

	const titles: Record<string, string> = {
		'/': 'Inbox',
		'/saved': 'Saved',
		'/done': 'Done',
		'/pinned': 'Pinned',
		'/all': 'All',
		'/search': 'Search',
		'/library': 'Library',
		'/bookmarklet': 'Bookmarklet',
		'/settings': 'Settings'
	};
	const feedPath = $derived(
		page.url.pathname.startsWith('/feeds/') ? page.url.pathname.slice('/feeds/'.length) : null
	);
	const title = $derived(
		feedPath
			? (data.feeds?.find((feed) => feed.id === feedPath)?.title ?? 'Feed')
			: (titles[page.url.pathname] ?? APP_NAME)
	);

	const tabs = [
		{ href: resolve('/(app)'), path: '/', label: 'Inbox', icon: 'inbox' },
		{
			href: resolve('/(app)/[view]', { view: 'saved' }),
			path: '/saved',
			label: 'Saved',
			icon: 'bookmark'
		},
		{ href: resolve('/(app)/search'), path: '/search', label: 'Search', icon: 'search' },
		{ href: resolve('/(app)/library'), path: '/library', label: 'Library', icon: 'library' }
	];

	async function saveSettings(patch: Record<string, unknown>) {
		try {
			const response = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(patch)
			});
			if (!response.ok) console.error('Could not save settings', response.status);
		} catch (error) {
			console.error('Could not save settings', error);
		}
	}

	function toggleTheme() {
		void saveSettings({ theme: toggleThemeClass() });
	}

	function toggleSidebar() {
		sidebarOpen = !sidebarOpen;
		void saveSettings({ sidebarOpen });
	}

	function openSave() {
		saveOpen = true;
	}

	function openAddFeed() {
		addFeedOpen = true;
	}

	async function signOut() {
		const result = await authClient.signOut();
		if (result.error) {
			console.error('Could not sign out', result.error);
			return;
		}
		await goto(resolve('/login'));
	}

	setShell({
		sidebarOpen: () => sidebarOpen,
		toggleSidebar,
		openPalette: () => (paletteOpen = true),
		openSave,
		openAddFeed,
		openHelp: () => (helpOpen = true),
		setBulkActive: (active: boolean) => (bulkActive = active)
	});

	onMount(() => {
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (timezone && !data.settings.timezone) void saveSettings({ timezone });

		const unregisterTheme = registerShortcut('t', toggleTheme);
		const unregisterSidebar = registerShortcut('[', toggleSidebar);
		const unregisterSave = registerShortcut('a', openSave);

		return () => {
			unregisterTheme();
			unregisterSidebar();
			unregisterSave();
		};
	});
</script>

<svelte:head>
	<title>{title} · {APP_NAME}</title>
</svelte:head>

<SaveDialog bind:open={saveOpen} />
<ClipboardPrompt />
<AddFeedDialog bind:open={addFeedOpen} />
<GlobalShortcuts bind:helpOpen />
<CommandPalette
	bind:open={paletteOpen}
	feeds={data.feeds}
	onSave={openSave}
	onAddFeed={openAddFeed}
	onHelp={() => (helpOpen = true)}
	onToggleTheme={toggleTheme}
	onToggleSidebar={toggleSidebar}
	onSignOut={signOut}
/>

<div
	class="flex h-dvh overflow-hidden bg-frame text-text max-md:flex-col max-md:bg-bg md:pt-7 md:pr-2.5 md:pb-2.5 lg:py-2 lg:pr-2"
>
	<aside
		class={[
			'hidden h-full shrink-0 flex-col overflow-hidden transition-[width] duration-150 ease-out lg:flex',
			sidebarOpen ? 'w-56 px-2.5' : 'w-12'
		]}
	>
		<SidebarContent
			feeds={data.feeds}
			feedCounts={data.feedCounts}
			counts={data.viewCounts}
			collapsed={!sidebarOpen}
			onCollapse={toggleSidebar}
			onSave={openSave}
			onAddFeed={openAddFeed}
			onPalette={() => (paletteOpen = true)}
			onHelp={() => (helpOpen = true)}
			onSignOut={signOut}
		/>
	</aside>

	<div class="hidden h-full shrink-0 md:flex lg:hidden">
		<SplitRail onSave={openSave} />
	</div>

	<main
		class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg md:rounded-xl md:border md:border-border lg:rounded-lg"
	>
		<div class="flex min-h-0 flex-1 flex-col overflow-y-auto">{@render children()}</div>
	</main>

	<button
		type="button"
		class={[
			'fixed right-4 bottom-[100px] z-20 size-[52px] place-items-center rounded-full border border-border bg-raised text-text shadow-lg focus:outline-none focus-visible:border-accent md:hidden',
			bulkActive || page.url.pathname === '/library' ? 'hidden' : 'grid'
		]}
		aria-label="Save article"
		title="Save article (a)"
		onclick={openSave}
	>
		<Icon name="plus" size={22} />
	</button>

	<nav
		class="flex h-[84px] shrink-0 items-center border-t border-border bg-frame px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),30px)] md:hidden"
		aria-label="Main"
	>
		{#each tabs as tab (tab.label)}
			{@const current = page.url.pathname === tab.path}
			<a
				href={tab.href}
				aria-current={current ? 'page' : undefined}
				class={[
					'flex h-full flex-1 flex-col items-center justify-center gap-0.5 text-sm font-medium',
					current ? 'text-accent' : 'text-muted'
				]}
			>
				<Icon name={tab.icon} size={22} />
				{tab.label}
			</a>
		{/each}
	</nav>
</div>
