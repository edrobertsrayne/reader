<script lang="ts">
	import { Popover } from 'bits-ui';
	import type { Typography } from '#lib/server/db/schema.ts';

	type Props = {
		typography: Typography;
		onchange: (typography: Typography) => void;
	};

	let { typography, onchange }: Props = $props();

	function update(patch: Partial<Typography>) {
		onchange({ ...typography, ...patch });
	}

	const widths = [
		{ value: 'narrow', label: 'Narrow' },
		{ value: 'normal', label: 'Normal' },
		{ value: 'wide', label: 'Wide' }
	] as const;

	const heights = [
		{ value: 'tight', label: 'Tight' },
		{ value: 'normal', label: 'Normal' },
		{ value: 'loose', label: 'Loose' }
	] as const;
</script>

<Popover.Root>
	<Popover.Trigger
		class="flex h-[30px] items-center rounded-[7px] px-2 text-[15px] font-semibold text-muted hover:bg-hover hover:text-text focus:outline-none data-[state=open]:bg-hover data-[state=open]:text-text"
		aria-label="Typography"
		title="Typography (Aa)"
	>
		Aa
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			sideOffset={8}
			align="end"
			class="z-50 w-60 rounded-xl border border-border bg-bg p-3 text-text shadow-xl focus:outline-none"
		>
			<p class="mb-1.5 text-[11px] font-medium text-muted">Font</p>
			<div class="flex rounded-lg bg-kbd p-0.5">
				<button
					type="button"
					class={[
						'flex h-7 flex-1 items-center justify-center rounded-md text-[12px] font-medium',
						typography.font === 'serif' ? 'bg-bg text-text shadow-sm' : 'text-muted'
					]}
					onclick={() => update({ font: 'serif' })}
					aria-pressed={typography.font === 'serif'}
				>
					Serif
				</button>
				<button
					type="button"
					class={[
						'flex h-7 flex-1 items-center justify-center rounded-md text-[12px] font-medium',
						typography.font === 'sans' ? 'bg-bg text-text shadow-sm' : 'text-muted'
					]}
					onclick={() => update({ font: 'sans' })}
					aria-pressed={typography.font === 'sans'}
				>
					Sans
				</button>
			</div>

			<div class="mt-2.5 flex items-center justify-between">
				<p class="text-[11px] font-medium text-muted">Size</p>
				<p class="text-[11px] text-faint tabular-nums">{typography.size}px</p>
			</div>
			<div class="mt-1.5 flex rounded-lg bg-kbd p-0.5">
				<button
					type="button"
					class="flex h-7 flex-1 items-center justify-center rounded-md text-[12px] font-medium text-muted disabled:opacity-40"
					onclick={() => update({ size: Math.max(14, typography.size - 1) })}
					disabled={typography.size <= 14}
					aria-label="Smaller text"
				>
					A−
				</button>
				<button
					type="button"
					class="flex h-7 flex-1 items-center justify-center rounded-md text-[13px] font-medium text-muted disabled:opacity-40"
					onclick={() => update({ size: Math.min(26, typography.size + 1) })}
					disabled={typography.size >= 26}
					aria-label="Larger text"
				>
					A+
				</button>
			</div>

			<p class="mt-2.5 mb-1.5 text-[11px] font-medium text-muted">Width</p>
			<div class="flex rounded-lg bg-kbd p-0.5">
				{#each widths as width (width.value)}
					<button
						type="button"
						class={[
							'flex h-7 flex-1 items-center justify-center rounded-md text-[11.5px] font-medium',
							typography.width === width.value ? 'bg-bg text-text shadow-sm' : 'text-muted'
						]}
						onclick={() => update({ width: width.value })}
						aria-pressed={typography.width === width.value}
					>
						{width.label}
					</button>
				{/each}
			</div>

			<p class="mt-2.5 mb-1.5 text-[11px] font-medium text-muted">Line height</p>
			<div class="flex rounded-lg bg-kbd p-0.5">
				{#each heights as height (height.value)}
					<button
						type="button"
						class={[
							'flex h-7 flex-1 items-center justify-center rounded-md text-[11.5px] font-medium',
							typography.lineHeight === height.value ? 'bg-bg text-text shadow-sm' : 'text-muted'
						]}
						onclick={() => update({ lineHeight: height.value })}
						aria-pressed={typography.lineHeight === height.value}
					>
						{height.label}
					</button>
				{/each}
			</div>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
