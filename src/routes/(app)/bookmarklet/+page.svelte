<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Bookmarklet · {APP_NAME}</title>
</svelte:head>

<div class="mx-auto max-w-[600px] px-5 pt-12">
	<h2 class="text-lg font-semibold tracking-tight">Save from anywhere</h2>
	<p class="mt-1.5 max-w-[440px] text-base leading-relaxed text-muted">
		Drag this link to your bookmarks bar. Clicking it on any page opens a small popup on this app,
		saves the page and closes itself.
	</p>

	<!-- eslint-disable svelte/no-navigation-without-resolve -- this href is the bookmarklet's javascript: source, not an app link -->
	<a
		data-testid="bookmarklet"
		href={data.code}
		draggable="true"
		class="mt-7 inline-flex h-8 cursor-grab items-center gap-2 rounded-md border border-border bg-bg px-3.5 text-base font-medium text-text hover:border-muted focus:outline-none active:cursor-grabbing"
		onclick={(event) => event.preventDefault()}
	>
		<Logo />
		Save to {APP_NAME}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->

	<p class="mt-3 text-sm leading-relaxed text-faint">
		Works in Firefox, Chromium-based browsers, and mobile browsers that support bookmarklets. Drag
		it once per browser.
	</p>
</div>
