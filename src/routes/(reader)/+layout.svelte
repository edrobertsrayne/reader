<script lang="ts">
	import './article.css';
	import { onMount } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { toggleTheme } from '#lib/theme.ts';
	import GlobalShortcuts from '#lib/components/GlobalShortcuts.svelte';
	import SaveDialog from '#lib/components/SaveDialog.svelte';
	import ClipboardPrompt from '#lib/components/ClipboardPrompt.svelte';
	import AddFeedDialog from '#lib/components/AddFeedDialog.svelte';
	import OfflineBadge from '#lib/components/OfflineBadge.svelte';
	import { isOffline, onConnectivityChange } from '#lib/offline.ts';
	import { offlineUrlFor, shouldRerouteOffline } from '#lib/offline-routes.ts';
	import {
		cacheOfflineArticle,
		startOfflineSync,
		toOfflineArticle,
		type OfflineSourceItem
	} from '#lib/offline-sync.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let saveOpen = $state(false);
	let addFeedOpen = $state(false);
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

	// Write-through: an article opened online is available offline straight away.
	$effect(() => {
		const item = page.data.item as OfflineSourceItem | null | undefined;
		if (!item) return;

		const article = toOfflineArticle(item);
		if (article) void cacheOfflineArticle(data.userId, article);
	});

	onMount(() => {
		startOfflineSync(data.userId);
		offline = isOffline();
		const stopConnectivity = onConnectivityChange((online) => {
			offline = !online;
			if (!online && page.url.pathname !== '/offline') {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- offlineUrlFor builds an app path
				void goto(offlineUrlFor(page.url), { replace: true });
			}
		});

		const unregisterTheme = registerShortcut('t', () => {
			const theme = toggleTheme();
			void fetch('/api/settings', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ theme })
			});
		});
		const unregisterSave = registerShortcut('a', () => (saveOpen = true));

		return () => {
			unregisterTheme();
			unregisterSave();
			stopConnectivity();
		};
	});
</script>

<SaveDialog bind:open={saveOpen} />
<ClipboardPrompt />
<AddFeedDialog bind:open={addFeedOpen} />
<GlobalShortcuts />
{@render children()}

{#if offline}
	<div class="pointer-events-none fixed right-3 bottom-3 z-50">
		<OfflineBadge />
	</div>
{/if}
