<script lang="ts">
	const paths: Record<string, string> = {
		inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
		'panel-left': 'M4 5h16v14H4zM9 5v14',
		plus: 'M12 5v14M5 12h14',
		'sign-out': 'M15 4h4v16h-4M10 12H3M7 8l-4 4 4 4',
		external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
		'arrow-right': 'M5 12h14M13 6l6 6-6 6',
		'panel-right': 'M4 5h16v14H4zM15 5v14',
		bookmark: 'M6 4h12v16l-6-4-6 4z',
		wand: 'M15 4l5 5M4 20l11-11M6 3l.7 2.3L9 6l-2.3.7L6 9l-.7-2.3L3 6l2.3-.7z',
		info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
		list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
		back: 'M19 12H5M11 6l-6 6 6 6',
		check: 'M5 12l5 5L20 6',
		clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
		pin: 'M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v6',
		menu: 'M4 6h16M4 12h16M4 18h16',
		settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
		close: 'M6 6l12 12M18 6L6 18',
		select: 'M4 5h16v14H4zM8 12l3 3 5-6',
		calendar: 'M4 6h16v14H4zM8 3v6M16 3v6M4 11h16',
		theme: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v18M12 3a9 9 0 0 1 0 18',
		search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
		mail: 'M3 6h18v12H3zM3 7l9 6 9-6'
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
