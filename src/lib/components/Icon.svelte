<script lang="ts">
	const paths: Record<string, string> = {
		inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
		'panel-left': 'M4 5h16v14H4zM9 5v14',
		plus: 'M12 5v14M5 12h14',
		'sign-out': 'M15 4h4v16h-4M10 12H3M7 8l-4 4 4 4'
	};

	let {
		name,
		size = 16,
		class: className = ''
	}: { name: string; size?: number; class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width={size}
	height={size}
	fill="none"
	stroke="currentColor"
	stroke-width="1.75"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	class={className}
>
	<path d={paths[name] ?? ''} />
</svg>
