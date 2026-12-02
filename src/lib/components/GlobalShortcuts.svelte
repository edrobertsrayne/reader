<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { undoLatest } from '#lib/triage-client.ts';
	import ShortcutsHelp from './ShortcutsHelp.svelte';

	let { helpOpen = $bindable(false) }: { helpOpen?: boolean } = $props();

	onMount(() => {
		const unregister = [
			registerShortcut('z', () => void undoLatest()),
			registerShortcut('?', () => (helpOpen = true)),
			registerShortcut('shift+?', () => (helpOpen = true)),
			registerShortcut('g i', () => void goto(resolve('/(app)'))),
			registerShortcut('g s', () => void goto(resolve('/(app)/[view]', { view: 'saved' }))),
			registerShortcut('g d', () => void goto(resolve('/(app)/[view]', { view: 'done' }))),
			registerShortcut('g p', () => void goto(resolve('/(app)/[view]', { view: 'pinned' }))),
			registerShortcut('g a', () => void goto(resolve('/(app)/[view]', { view: 'all' })))
		];

		return () => {
			for (const stop of unregister) stop();
		};
	});
</script>

<ShortcutsHelp bind:open={helpOpen} />
