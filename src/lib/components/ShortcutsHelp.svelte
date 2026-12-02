<script lang="ts">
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
			title: 'Reading and app',
			items: [
				['shift+u', 'Mark unread'],
				['v', 'Open original'],
				['a', 'Save an article'],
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
		<Dialog.Overlay class="fixed inset-0 z-50 bg-overlay" />
		<Dialog.Content
			class="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,620px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-bg p-5 shadow-xl"
		>
			<div class="flex items-start justify-between">
				<div>
					<Dialog.Title class="text-[15px] font-semibold text-text">
						Keyboard shortcuts
					</Dialog.Title>
					<Dialog.Description class="mt-0.5 text-[12px] text-muted">
						Every triage action is also available from the mouse.
					</Dialog.Description>
				</div>
				<Dialog.Close
					class="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none"
					aria-label="Close shortcuts"
				>
					✕
				</Dialog.Close>
			</div>

			<div class="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
				{#each groups as group (group.title)}
					<section>
						<h2 class="text-[10px] font-semibold tracking-[0.08em] text-faint uppercase">
							{group.title}
						</h2>
						<dl class="mt-1.5 space-y-1">
							{#each group.items as [keys, label] (keys)}
								<div class="flex items-center justify-between gap-3 text-[12px]">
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
