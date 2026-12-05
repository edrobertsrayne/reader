<script lang="ts">
	import Icon from './Icon.svelte';
	import {
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		ICON_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import { MARK_NEW } from '#lib/terminology.ts';
	import { Dialog } from 'bits-ui';

	type Props = { open: boolean };
	let { open = $bindable(false) }: Props = $props();

	const groups = [
		{
			title: 'Move',
			items: [
				['j / k', 'Next / previous item'],
				['o / Enter', 'Open item'],
				['u / Esc', 'Back to the list']
			]
		},
		{
			title: 'Triage',
			items: [
				['e', 'Done and next'],
				['z', 'Undo the last action'],
				['b', 'Snooze'],
				['p', 'Pin or unpin'],
				['x', 'Select for bulk actions']
			]
		},
		{
			title: 'Go to',
			items: [
				['g i', 'Inbox'],
				['g s', 'Saved'],
				['g d', 'Done'],
				['g p', 'Pinned'],
				['g a', 'All']
			]
		},
		{
			title: 'Reader',
			items: [['j / k', 'Next / previous article']]
		},
		{
			title: 'Reading and app',
			items: [
				['shift+u', MARK_NEW],
				['v', 'Open original'],
				['a', 'Save an article'],
				['ctrl+/ / cmd+/', 'Command palette'],
				['/', 'Search everything'],
				['[', 'Collapse sidebar'],
				[']', 'Toggle info rail'],
				['t', 'Toggle theme'],
				['?', 'This help']
			]
		}
	];
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-50']} />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,620px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5'
			]}
		>
			<div class="flex items-start justify-between">
				<div>
					<Dialog.Title class={DIALOG_TITLE_CLASS}>Keyboard shortcuts</Dialog.Title>
					<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
						Every triage action is also available from the mouse.
					</Dialog.Description>
				</div>
				<Dialog.Close class={ICON_BUTTON_CLASS} aria-label="Close shortcuts">
					<Icon name="close" size={16} />
				</Dialog.Close>
			</div>

			<div class="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
				{#each groups as group (group.title)}
					<section>
						<h2 class="section-label">
							{group.title}
						</h2>
						<dl class="mt-1.5 space-y-1">
							{#each group.items as [keys, label] (keys)}
								<div class="flex items-center justify-between gap-3 text-base">
									<dt class="text-muted">{label}</dt>
									<dd class="flex shrink-0 gap-1">
										{#each keys.split(' / ') as key (key)}
											<kbd>{key}</kbd>
										{/each}
									</dd>
								</div>
							{/each}
						</dl>
					</section>
				{/each}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
