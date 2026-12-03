<script lang="ts">
	import './article.css';
	import { onMount } from 'svelte';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { toggleTheme } from '#lib/theme.ts';
	import GlobalShortcuts from '#lib/components/GlobalShortcuts.svelte';
	import SaveDialog from '#lib/components/SaveDialog.svelte';
	import ClipboardPrompt from '#lib/components/ClipboardPrompt.svelte';
	import AddFeedDialog from '#lib/components/AddFeedDialog.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	let saveOpen = $state(false);
	let addFeedOpen = $state(false);

	onMount(() => {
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
		};
	});
</script>

<SaveDialog bind:open={saveOpen} />
<ClipboardPrompt />
<AddFeedDialog bind:open={addFeedOpen} />
<GlobalShortcuts />
{@render children()}
