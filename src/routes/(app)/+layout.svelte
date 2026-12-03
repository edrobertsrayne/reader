<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Dialog } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';
	import { ICON_BUTTON_CLASS } from '#lib/ui.ts';
	import SidebarContent from '#lib/components/SidebarContent.svelte';
	import GlobalShortcuts from '#lib/components/GlobalShortcuts.svelte';
	import OfflineBadge from '#lib/components/OfflineBadge.svelte';
	import { authClient } from '#lib/auth-client.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { toggleTheme as toggleThemeClass } from '#lib/theme.ts';
	import { isOffline, onConnectivityChange } from '#lib/offline.ts';
	import { offlineUrlFor, shouldRerouteOffline } from '#lib/offline-routes.ts';
	import { clearOfflineCache, startOfflineSync } from '#lib/offline-sync.ts';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import SaveDialog from '#lib/components/SaveDialog.svelte';
	import ClipboardPrompt from '#lib/components/ClipboardPrompt.svelte';
	import AddFeedDialog from '#lib/components/AddFeedDialog.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let sidebarOpen = $state(untrack(() => data.settings.sidebarOpen));
	let saveOpen = $state(false);
	let addFeedOpen = $state(false);
	let drawerOpen = $state(false);
	let helpOpen = $state(false);
	let paletteOpen = $state(false);
	let offline = $state(false);

	// Offline is read-only: send internal navigation to the cached reader instead. External
	// links and 'leave' navigations (reload, address bar) stay with the browser.
	beforeNavigate(({ to, type, cancel }) => {
		if (!to || !isOffline() || !shouldRerouteOffline({ url: to.url, type }, location.origin)) {
			return;
		}
		cancel();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- offlineUrlFor builds an app path
		void goto(offlineUrlFor(to.url));
	});

	const titles: Record<string, string> = {
		'/': 'Inbox',
		'/saved': 'Saved',
		'/done': 'Done',
		'/pinned': 'Pinned',
		'/all': 'All',
		'/search': 'Search',
		'/bookmarklet': 'Bookmarklet',
		'/settings': 'Settings'
	};
	const feedPath = $derived(
		page.url.pathname.startsWith('/feeds/') ? page.url.pathname.slice('/feeds/'.length) : null
	);
	const title = $derived(
		feedPath
			? (data.feeds?.find((feed) => feed.id === feedPath)?.title ?? 'Feed')
			: (titles[page.url.pathname] ?? 'reader')
	);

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

	function toggleNavigation() {
		if (window.matchMedia('(max-width: 767px)').matches) drawerOpen = !drawerOpen;
		else toggleSidebar();
	}

	function toggleSidebar() {
		sidebarOpen = !sidebarOpen;
		void saveSettings({ sidebarOpen });
	}

	function openSave() {
		drawerOpen = false;
		saveOpen = true;
	}

	function openAddFeed() {
		drawerOpen = false;
		addFeedOpen = true;
	}

	async function signOut() {
		const result = await authClient.signOut();
		if (result.error) {
			console.error('Could not sign out', result.error);
			return;
		}
		// The cached articles are per user and must not survive the sign-out.
		await clearOfflineCache();
		await goto(resolve('/login'));
	}

	onMount(() => {
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (timezone && !data.settings.timezone) void saveSettings({ timezone });

		startOfflineSync(data.user.id);
		offline = isOffline();
		const stopConnectivity = onConnectivityChange((online) => {
			offline = !online;
			if (!online && page.url.pathname !== '/offline') {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- offlineUrlFor builds an app path
				void goto(offlineUrlFor(page.url), { replace: true });
			}
		});

		const unregisterTheme = registerShortcut('t', toggleTheme);
		const unregisterSidebar = registerShortcut('[', toggleNavigation);
		const unregisterSave = registerShortcut('a', openSave);

		return () => {
			unregisterTheme();
			unregisterSidebar();
			unregisterSave();
			stopConnectivity();
		};
	});
</script>

<svelte:head>
	<title>{title} · reader</title>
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
	onToggleSidebar={toggleNavigation}
	onSignOut={signOut}
/>

<div class="flex h-dvh overflow-hidden bg-bg text-text">
	<aside
		class="hidden shrink-0 flex-col border-r border-border bg-side transition-[width] duration-150 ease-out md:flex"
		class:w-56={sidebarOpen}
		class:w-12={!sidebarOpen}
	>
		<SidebarContent
			email={data.user.email}
			feeds={data.feeds}
			collapsed={!sidebarOpen}
			onCollapse={toggleSidebar}
			onSave={openSave}
			onAddFeed={openAddFeed}
			onSignOut={signOut}
		/>
	</aside>

	<Dialog.Root bind:open={drawerOpen}>
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay md:hidden" />
			<Dialog.Content
				class="fixed inset-y-0 left-0 z-50 w-64 border-r border-border bg-side md:hidden"
			>
				<Dialog.Title class="sr-only">Navigation</Dialog.Title>
				<SidebarContent
					email={data.user.email}
					feeds={data.feeds}
					onCollapse={() => (drawerOpen = false)}
					onNavigate={() => (drawerOpen = false)}
					onSave={openSave}
					onAddFeed={openAddFeed}
					onSignOut={signOut}
				/>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>

	<main class="flex min-w-0 flex-1 flex-col">
		<header class="flex h-[52px] shrink-0 items-center gap-2 border-b border-border px-3 md:px-5">
			<button
				type="button"
				class={[ICON_BUTTON_CLASS, 'md:hidden']}
				aria-label="Open navigation"
				onclick={() => (drawerOpen = true)}
			>
				<Icon name="menu" size={16} />
			</button>
			<h1 class="text-md font-semibold tracking-tight">{title}</h1>
			<span class="flex-1"></span>
			<button
				type="button"
				class={ICON_BUTTON_CLASS}
				aria-label="Command palette"
				title="Command palette (Ctrl+K)"
				onclick={() => (paletteOpen = true)}
			>
				<Icon name="search" size={16} />
			</button>
			<button
				type="button"
				class={ICON_BUTTON_CLASS}
				aria-label="Keyboard shortcuts"
				title="Keyboard shortcuts (?)"
				onclick={() => (helpOpen = true)}
			>
				?
			</button>
		</header>
		<div class="flex-1 overflow-y-auto">
			{@render children()}
		</div>
	</main>
</div>

{#if offline}
	<div class="pointer-events-none fixed right-3 bottom-3 z-50">
		<OfflineBadge />
	</div>
{/if}
