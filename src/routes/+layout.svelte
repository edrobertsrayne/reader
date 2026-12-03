<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import { Tooltip } from 'bits-ui';
	import { Toaster } from 'svelte-sonner';
	import favicon from '#lib/assets/favicon.svg';
	import { watchSystemTheme } from '#lib/theme.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(() => {
		// Lets the end-to-end suite wait for hydration before sending shortcuts.
		document.documentElement.dataset.hydrated = 'true';
		return watchSystemTheme();
	});
</script>

<svelte:head>
	<link rel="icon" type="image/svg+xml" href={favicon} />
</svelte:head>

<Tooltip.Provider delayDuration={250}>
	{@render children()}
</Tooltip.Provider>

<Toaster toastOptions={{ unstyled: true }} />
