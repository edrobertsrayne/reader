<script lang="ts">
	import { CalendarDateTime, fromAbsolute, toCalendarDateTime } from '@internationalized/date';
	import { DatePicker, Dialog, DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import type { SnoozePreset } from '#lib/snooze.ts';
	import { fetchSnoozeOptions, type SnoozeOptionsResponse } from '#lib/triage-client.ts';
	import Icon from './Icon.svelte';

	type Props = {
		onselect: (at: Date) => void;
		children?: Snippet;
		class?: string;
		ariaLabel?: string;
		title?: string;
		align?: 'start' | 'center' | 'end';
		id?: string;
		onOpenChange?: (open: boolean) => void;
	};

	let {
		onselect,
		children,
		class: className = '',
		ariaLabel = 'Snooze',
		title = 'Snooze (b)',
		align = 'end',
		id,
		onOpenChange
	}: Props = $props();

	const LABELS: Record<SnoozePreset, string> = {
		later: 'Later today',
		tomorrow: 'Tomorrow',
		weekend: 'This weekend',
		'next-week': 'Next week',
		someday: 'Someday'
	};

	let open = $state(false);
	let loading = $state(false);
	let options = $state<SnoozeOptionsResponse | null>(null);
	let pickerOpen = $state(false);
	let picked = $state<CalendarDateTime | undefined>(undefined);

	async function load() {
		loading = true;
		options = await fetchSnoozeOptions();
		loading = false;
	}

	function handleOpenChange(next: boolean) {
		open = next;
		onOpenChange?.(next);
		if (next) {
			options = null;
			void load();
		}
	}

	function format(at: string): string {
		return new Intl.DateTimeFormat(undefined, {
			timeZone: options?.timezone,
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(at));
	}

	function choose(at: string) {
		onselect(new Date(at));
	}

	function openPicker() {
		const timezone = options?.timezone ?? 'UTC';
		picked = toCalendarDateTime(fromAbsolute(Date.now() + 24 * 60 * 60 * 1000, timezone));
		pickerOpen = true;
	}

	function confirmPicker() {
		if (!picked) return;
		const at = picked.toDate(options?.timezone ?? 'UTC');
		pickerOpen = false;
		onselect(at);
	}
</script>

<DropdownMenu.Root {open} onOpenChange={handleOpenChange}>
	<DropdownMenu.Trigger {id} class={className} aria-label={ariaLabel} {title}>
		{@render children?.()}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			{align}
			sideOffset={6}
			class="z-50 w-[268px] rounded-lg border border-border bg-bg p-1 shadow-lg"
		>
			{#if options}
				{#each options.options as option (option.preset)}
					<DropdownMenu.Item
						class="flex h-8 items-center gap-2 rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
						onSelect={() => choose(option.at)}
					>
						<span>{LABELS[option.preset]}</span>
						<span class="ml-auto text-[11px] text-faint tabular-nums">{format(option.at)}</span>
					</DropdownMenu.Item>
				{/each}
				<DropdownMenu.Separator class="my-1 h-px bg-border" />
				<DropdownMenu.Item
					class="flex h-8 items-center gap-2 rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
					onSelect={openPicker}
				>
					<Icon name="calendar" size={14} class="text-muted" />
					Pick a date…
				</DropdownMenu.Item>
			{:else if loading}
				<p class="px-2 py-1.5 text-[12px] text-muted">Working out times…</p>
			{:else}
				<DropdownMenu.Item
					class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
					onSelect={load}
				>
					Couldn't load times. Retry
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<Dialog.Root bind:open={pickerOpen}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-overlay" />
		<Dialog.Content
			class="fixed top-1/2 left-1/2 z-50 w-[min(92vw,340px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-bg p-4 shadow-xl"
		>
			<Dialog.Title class="text-[13px] font-semibold text-text">Pick a snooze time</Dialog.Title>
			<Dialog.Description class="mt-0.5 text-[12px] text-muted">
				In {options?.timezone ?? 'your timezone'}.
			</Dialog.Description>

			<DatePicker.Root bind:value={picked} granularity="minute" hourCycle={24}>
				<DatePicker.Label class="sr-only">Snooze until</DatePicker.Label>
				<DatePicker.Input
					class="flex h-9 w-full items-center gap-0.5 rounded-md border border-border bg-bg px-2 text-[13px] text-text"
				>
					{#snippet children({ segments })}
						{#each segments as { part, value }, index (part + index)}
							<DatePicker.Segment {part} class="rounded px-0.5 focus:bg-kbd focus:outline-none">
								{value}
							</DatePicker.Segment>
						{/each}
						<DatePicker.Trigger
							class="ml-auto grid size-7 place-items-center rounded text-muted hover:bg-hover hover:text-text"
							aria-label="Open calendar"
						>
							<Icon name="calendar" size={14} />
						</DatePicker.Trigger>
					{/snippet}
				</DatePicker.Input>
				<DatePicker.Content sideOffset={6} class="z-[60]">
					<DatePicker.Calendar class="rounded-lg border border-border bg-bg p-2.5 shadow-lg">
						{#snippet children({ months, weekdays })}
							<DatePicker.Header class="flex items-center justify-between pb-2">
								<DatePicker.PrevButton
									class="grid size-7 place-items-center rounded text-muted hover:bg-hover hover:text-text"
									aria-label="Previous month"
								>
									‹
								</DatePicker.PrevButton>
								<DatePicker.Heading class="text-[12px] font-medium" />
								<DatePicker.NextButton
									class="grid size-7 place-items-center rounded text-muted hover:bg-hover hover:text-text"
									aria-label="Next month"
								>
									›
								</DatePicker.NextButton>
							</DatePicker.Header>
							{#each months as month (month.value)}
								<DatePicker.Grid class="border-collapse">
									<DatePicker.GridHead>
										<DatePicker.GridRow class="flex">
											{#each weekdays as day (day)}
												<DatePicker.HeadCell
													class="grid size-8 place-items-center text-[10px] text-faint"
												>
													{day.slice(0, 2)}
												</DatePicker.HeadCell>
											{/each}
										</DatePicker.GridRow>
									</DatePicker.GridHead>
									<DatePicker.GridBody>
										{#each month.weeks as week (week)}
											<DatePicker.GridRow class="flex">
												{#each week as date (date)}
													<DatePicker.Cell {date} month={month.value} class="size-8">
														<DatePicker.Day
															class="grid size-8 place-items-center rounded text-[12px] text-text hover:bg-hover data-disabled:pointer-events-none data-outside-month:text-faint data-selected:bg-accent data-selected:text-bg data-unavailable:line-through"
														/>
													</DatePicker.Cell>
												{/each}
											</DatePicker.GridRow>
										{/each}
									</DatePicker.GridBody>
								</DatePicker.Grid>
							{/each}
						{/snippet}
					</DatePicker.Calendar>
				</DatePicker.Content>
			</DatePicker.Root>

			<div class="mt-4 flex justify-end gap-2">
				<button
					type="button"
					class="h-8 rounded-md px-3 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none"
					onclick={() => (pickerOpen = false)}
				>
					Cancel
				</button>
				<button
					type="button"
					class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-50"
					disabled={!picked}
					onclick={confirmPicker}
				>
					Snooze
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
