<script lang="ts">
	let { size = 18, class: className = '' }: { size?: number; class?: string } = $props();
</script>

<!-- The reader mark: a half-filled circle, drawn so it looks the same on every platform. -->
<svg
	viewBox="0 0 20 20"
	width={size}
	height={size}
	class={['shrink-0 text-accent', className]}
	aria-hidden="true"
>
	<circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5" />
	<path d="M10 1.75a8.25 8.25 0 0 0 0 16.5z" fill="currentColor" />
</svg>
