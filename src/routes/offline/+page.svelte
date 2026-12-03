<script lang="ts">
	import '../(reader)/article.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { BADGE_CLASS, GHOST_BUTTON_CLASS, NOTICE_CLASS, OUTLINE_BUTTON_CLASS } from '#lib/ui.ts';
	import { readingStyle } from '#lib/reading.ts';
	import { hostname, readingTime } from '#lib/format.ts';
	import { isOffline, onConnectivityChange } from '#lib/offline.ts';
	import type { Typography } from '#lib/server/db/schema.ts';
	import {
		OFFLINE_USER_KEY,
		openOfflineStore,
		type OfflineArticle,
		type OfflineStore,
		type OfflineSummary
	} from '#lib/offline-store.ts';

	// Mirrors the server default in src/lib/server/db/schema.ts for a cache written before the
	// typography row existed. Importing the schema module here would pull Drizzle into the client.
	const FALLBACK_TYPOGRAPHY: Typography = {
		font: 'serif',
		size: 21,
		width: 'normal',
		lineHeight: 'normal'
	};

	// A client-only route shows this shell before onMount runs, so start from the empty state.
	const selectedId = $derived(page.url.searchParams.get('id'));
	let articles = $state<OfflineSummary[]>([]);
	let article = $state<OfflineArticle | null>(null);
	let typography = $state<Typography>(FALLBACK_TYPOGRAPHY);
	let ready = $state(false);
	let offline = $state<boolean | null>(null);
	let store = $state<OfflineStore | null>(null);

	onMount(() => {
		offline = isOffline();
		const stopConnectivity = onConnectivityChange((online) => (offline = !online));
		void open();

		return () => {
			stopConnectivity();
			store?.close();
		};
	});

	function readUserId(): string | null {
		try {
			return localStorage.getItem(OFFLINE_USER_KEY);
		} catch {
			return null;
		}
	}

	async function open(): Promise<void> {
		const userId = readUserId();
		if (!userId) {
			ready = true;
			return;
		}

		const opened = await openOfflineStore(userId);
		articles = await opened.list();
		typography = (await opened.getTypography()) ?? FALLBACK_TYPOGRAPHY;
		store = opened;
		ready = true;
	}

	function byline(entry: OfflineArticle): string {
		const parts: string[] = [];
		if (entry.author) parts.push(`By ${entry.author}`);
		const time = readingTime(entry.wordCount);
		if (time) parts.push(`${time} read`);
		return parts.join(' · ');
	}

	// The list's links stay on this route, so follow the id in the URL rather than only on mount.
	$effect(() => {
		const id = selectedId;
		const current = store;
		if (!ready || !current) return;

		if (!id) {
			article = null;
			return;
		}

		let active = true;
		void current.get(id).then((found) => {
			if (active) article = found;
		});

		return () => {
			active = false;
		};
	});
</script>

<svelte:head>
	<title>Offline · {APP_NAME}</title>
</svelte:head>

<div class="min-h-dvh bg-bg text-text">
	<header class="flex h-[52px] items-center gap-2 border-b border-border px-4 md:px-6">
		<span class="text-md font-semibold tracking-tight">{APP_NAME}</span>
		{#if offline === true}
			<span class={[BADGE_CLASS, 'bg-bg text-muted']} role="status">Offline</span>
		{/if}
	</header>

	<main class="mx-auto w-full max-w-[720px] px-4 py-6 md:px-6">
		{#if offline === false}
			<div class={[NOTICE_CLASS, 'mb-5 flex flex-wrap items-center gap-3']} role="status">
				<span>You're back online.</span>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a full navigation out of the offline shell -->
				<a class={OUTLINE_BUTTON_CLASS} href={resolve('/(app)')}>Open inbox</a>
			</div>
		{/if}

		{#if !ready}
			<p class="text-base text-muted">Loading saved articles…</p>
		{:else if selectedId}
			{#if article}
				<a class={[GHOST_BUTTON_CLASS, 'mb-3']} href={resolve('/offline')}>Back</a>
				<article class="reader-prose" style={readingStyle(typography)}>
					<header class="reader-head">
						<p class="reader-kicker">
							{article.sourceName || article.siteName || hostname(article.url)}
						</p>
						<h1>{article.title}</h1>
						<p class="reader-byline">{byline(article)}</p>
					</header>

					<div class="reader-body">
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized by extract() before storage -->
						{@html article.html}
					</div>
				</article>
			{:else}
				<p class="text-base text-muted">This article isn't available offline.</p>
				<a class={[GHOST_BUTTON_CLASS, 'mt-3']} href={resolve('/offline')}>
					Back to saved offline
				</a>
			{/if}
		{:else}
			<h2 class="mb-2 text-lg font-semibold tracking-tight">Saved offline</h2>
			{#if articles.length === 0}
				<p class="text-base text-muted">Nothing saved for offline reading yet.</p>
			{:else}
				<ul class="divide-y divide-border">
					{#each articles as entry (entry.id)}
						<li>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the id is a query parameter, not a path -->
							<a
								class="block rounded-sm px-2 py-3 hover:bg-hover"
								href={`${resolve('/offline')}?id=${encodeURIComponent(entry.id)}`}
							>
								<span class="block text-md font-medium">{entry.title}</span>
								<span class="mt-0.5 block text-sm text-muted">
									{entry.sourceName || entry.siteName || hostname(entry.url)}
									{readingTime(entry.wordCount) ? ` · ${readingTime(entry.wordCount)}` : ''}
								</span>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</main>
</div>
