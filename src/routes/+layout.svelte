<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import { Tooltip } from 'bits-ui';
	import { Toaster } from 'svelte-sonner';
	import favicon from '#lib/assets/favicon.svg';
	import Icon from '#lib/components/Icon.svelte';
	import { watchSystemTheme } from '#lib/theme.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const toastOptions = {
		unstyled: true,
		classes: {
			toast:
				'flex min-h-10 items-center gap-3 rounded-lg border border-border bg-raised py-2 pr-2 pl-3.5 text-text shadow-lg',
			title: 'text-base text-text',
			content: 'flex-1',
			icon: 'shrink-0 [&_svg]:size-4',
			actionButton:
				"ml-1 flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-base font-medium text-text hover:bg-hover focus:outline-none after:inline-grid after:h-[18px] after:min-w-[18px] after:place-items-center after:rounded-sm after:border after:border-border after:bg-kbd after:font-mono after:text-sm after:text-muted after:content-['Z']",
			success: '[&_[data-icon]]:text-success',
			info: '[&_[data-icon]]:text-muted',
			warning: '[&_[data-icon]]:text-warning',
			error: '[&_[data-icon]]:text-danger'
		}
	};

	onMount(() => {
		// Lets the end-to-end suite wait for hydration before sending shortcuts.
		document.documentElement.dataset.hydrated = 'true';
		return watchSystemTheme();
	});
</script>

{#snippet toastSuccessIcon()}
	<Icon name="check" size={14} class="text-success" />
{/snippet}

<svelte:head>
	<link rel="icon" type="image/svg+xml" href={favicon} />
</svelte:head>

<Tooltip.Provider delayDuration={250}>
	{@render children()}
</Tooltip.Provider>

<Toaster
	position="bottom-right"
	offset={16}
	mobileOffset={{ bottom: 72 }}
	successIcon={toastSuccessIcon}
	{toastOptions}
/>
