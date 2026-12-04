<script lang="ts">
	import { initial } from '#lib/format.ts';

	type Props = {
		name: string;
		faviconUrl?: string | null;
		size?: number;
		class?: string;
	};

	let { name, faviconUrl = null, size = 16, class: className = '' }: Props = $props();

	let failedUrl = $state<string | null>(null);
	let img = $state<HTMLImageElement | null>(null);

	// A load can fail before hydration attaches `onerror`; catch that case once the DOM is live.
	$effect(() => {
		if (img && img.complete && img.naturalWidth === 0) failedUrl = faviconUrl;
	});
	const paletteSize = 6;
	const tone = $derived(
		[...name].reduce((total, character) => (total * 31 + character.charCodeAt(0)) % paletteSize, 5)
	);
</script>

{#if faviconUrl && failedUrl !== faviconUrl}
	<img
		bind:this={img}
		src={faviconUrl}
		alt=""
		width={size}
		height={size}
		loading="lazy"
		decoding="async"
		class={['shrink-0 rounded-sm object-cover', className]}
		style:width={`${size}px`}
		style:height={`${size}px`}
		onerror={() => (failedUrl = faviconUrl)}
	/>
{:else}
	<span
		class={['grid shrink-0 place-items-center rounded-sm font-bold text-feed-icon-fg', className]}
		style:width={`${size}px`}
		style:height={`${size}px`}
		style:background-color={`var(--feed-icon-${tone})`}
		style:font-size={`${Math.max(8, Math.round(size * 0.58))}px`}
		aria-hidden="true"
	>
		{initial(name)}
	</span>
{/if}
