<script lang="ts">
	import { onMount } from 'svelte';
	import { CalendarDateTime, fromAbsolute, toCalendarDateTime } from '@internationalized/date';
	import {
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		MENU_CONTENT_CLASS,
		MENU_ITEM_CLASS,
		OUTLINE_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import { DatePicker, Dialog, DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import type { SnoozePreset } from '#lib/snooze.ts';
	import { fetchSnoozeOptions, type SnoozeOptionsResponse } from '#lib/triage-client.ts';
	import FeedIcon from './FeedIcon.svelte';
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
		itemTitle?: string;
		sourceName?: string | null;
	};

	let {
		onselect,
		children,
		class: className = '',
		ariaLabel = 'Snooze',
		title = 'Snooze (b)',
		align = 'end',
		id,
		onOpenChange,
		itemTitle,
		sourceName
	}: Props = $props();

	const LABELS: Record<SnoozePreset, string> = {
		later: 'Later today',
		tomorrow: 'Tomorrow',
		weekend: 'This weekend',
		'next-week': 'Next week',
		someday: 'Someday'
	};

	const ICONS: Record<SnoozePreset, string> = {
		later: 'moon',
		tomorrow: 'sun',
		weekend: 'sun',
		'next-week': 'calendar',
		someday: 'calendar'
	};

	let open = $state(false);
	let lastNotified = false;
	let isMobile = $state(false);
	let loading = $state(false);
	let options = $state<SnoozeOptionsResponse | null>(null);
	let pickerOpen = $state(false);
	let picked = $state<CalendarDateTime | undefined>(undefined);

	onMount(() => {
		const query = window.matchMedia('(max-width: 767px)');
		isMobile = query.matches;

		const update = (event: MediaQueryListEvent) => {
			if (event.matches === isMobile) return;
			if (open) handleOpenChange(false);
			isMobile = event.matches;
		};
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	async function load() {
		loading = true;
		options = await fetchSnoozeOptions();
		loading = false;
	}

	function handleOpenChange(next: boolean) {
		const wasOpen = open;
		open = next;
		if (lastNotified !== next) {
			lastNotified = next;
			onOpenChange?.(next);
		}
		if (next && !wasOpen) {
			options = null;
			void load();
		}
	}

	function time(at: string): string {
		return new Intl.DateTimeFormat(undefined, {
			timeZone: options?.timezone,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(new Date(at));
	}

	function dayKey(value: string): string {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone: options?.timezone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(new Date(value));
	}

	function weekdayTime(at: string): string {
		return new Intl.DateTimeFormat(undefined, {
			timeZone: options?.timezone,
			weekday: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(new Date(at));
	}

	function when(at: string, preset: SnoozePreset): string {
		if (preset === 'later') {
			return options && dayKey(at) === dayKey(options.now) ? time(at) : weekdayTime(at);
		}

		if (preset === 'someday') {
			return new Intl.DateTimeFormat(undefined, {
				timeZone: options?.timezone,
				weekday: 'short',
				month: 'short',
				day: 'numeric'
			}).format(new Date(at));
		}

		return weekdayTime(at);
	}

	function choose(at: string) {
		onselect(new Date(at));
		handleOpenChange(false);
	}

	function openPicker() {
		const timezone = options?.timezone ?? 'UTC';
		picked = toCalendarDateTime(fromAbsolute(Date.now() + 24 * 60 * 60 * 1000, timezone));
		handleOpenChange(false);
		pickerOpen = true;
	}

	function confirmPicker() {
		if (!picked) return;
		const at = picked.toDate(options?.timezone ?? 'UTC');
		pickerOpen = false;
		onselect(at);
	}
</script>

{#if isMobile}
	<Dialog.Root {open} onOpenChange={handleOpenChange}>
		<Dialog.Trigger {id} class={className} aria-label={ariaLabel} {title}>
			{@render children?.()}
		</Dialog.Trigger>
		<Dialog.Portal>
			<Dialog.Overlay class={[OVERLAY_CLASS, 'z-50']} />
			<Dialog.Content
				class="fx-sheet fixed inset-x-0 bottom-0 z-50 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-t-xl border-t border-border bg-raised p-2 pb-[max(2rem,env(safe-area-inset-bottom))] shadow-2xl focus:outline-none"
			>
				<Dialog.Description class="sr-only">
					Choose when this item returns to the inbox.
				</Dialog.Description>

				<div aria-hidden="true" class="mx-auto mb-2.5 h-[5px] w-9 rounded-full bg-faint/50"></div>

				<div class="flex items-center gap-2.5 px-3 pt-1 pb-3">
					{#if sourceName}
						<FeedIcon name={sourceName} size={20} />
					{/if}
					<div class="min-w-0">
						<Dialog.Title class="text-md font-semibold tracking-tight">Snooze until</Dialog.Title>
						{#if itemTitle}
							<p class="truncate text-base text-muted">{itemTitle}</p>
						{/if}
					</div>
				</div>

				{#if options}
					<div class="flex flex-col border-t border-border pt-1.5">
						{#each options.options as option, index (option.preset)}
							<button
								type="button"
								class={[
									'flex h-13 items-center gap-3.5 rounded-lg px-3 text-left hover:bg-hover focus:outline-none focus-visible:bg-hover',
									index === 0 && 'bg-hover'
								]}
								onclick={() => choose(option.at)}
							>
								<Icon name={ICONS[option.preset]} size={20} class="shrink-0 text-muted" />
								<span class="flex-1 text-md">{LABELS[option.preset]}</span>
								<span class="text-base text-muted tabular-nums">
									{when(option.at, option.preset)}
								</span>
							</button>
						{/each}
						<button
							type="button"
							class="flex h-13 items-center gap-3.5 rounded-lg px-3 text-left hover:bg-hover focus:outline-none focus-visible:bg-hover"
							onclick={openPicker}
						>
							<Icon name="calendar" size={20} class="shrink-0 text-muted" />
							<span class="flex-1 text-md">Pick a date and time…</span>
						</button>
					</div>
				{:else if loading}
					<p class="px-3 py-4 text-base text-muted">Working out times…</p>
				{:else}
					<button
						type="button"
						class="flex h-13 w-full items-center rounded-lg px-3 text-left text-base text-text hover:bg-hover focus:outline-none"
						onclick={load}
					>
						Couldn't load times. Retry
					</button>
				{/if}

				<button
					type="button"
					class="mt-2 h-12 w-full rounded-lg border border-border text-md font-medium text-body hover:bg-hover focus:outline-none focus-visible:bg-hover"
					onclick={() => handleOpenChange(false)}
				>
					Cancel
				</button>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{:else}
	<DropdownMenu.Root {open} onOpenChange={handleOpenChange}>
		<DropdownMenu.Trigger {id} class={className} aria-label={ariaLabel} {title}>
			{@render children?.()}
		</DropdownMenu.Trigger>
		<DropdownMenu.Portal>
			<DropdownMenu.Content {align} sideOffset={6} class={[MENU_CONTENT_CLASS, 'w-[268px]']}>
				{#if options}
					{#each options.options as option (option.preset)}
						<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => choose(option.at)}>
							<Icon name={ICONS[option.preset]} size={14} class="shrink-0 text-muted" />
							<span>{LABELS[option.preset]}</span>
							<span class="ml-auto text-sm text-faint tabular-nums">
								{when(option.at, option.preset)}
							</span>
						</DropdownMenu.Item>
					{/each}
					<DropdownMenu.Separator class="my-1 h-px bg-border" />
					<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={openPicker}>
						<Icon name="calendar" size={14} class="shrink-0 text-muted" />
						Pick a date and time…
					</DropdownMenu.Item>
				{:else if loading}
					<p class="px-2 py-1.5 text-base text-muted">Working out times…</p>
				{:else}
					<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={load}>
						Couldn't load times. Retry
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
{/if}

<Dialog.Root bind:open={pickerOpen}>
	<Dialog.Portal>
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-[60]']} />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-1/2 left-1/2 z-[60] w-[min(92vw,340px)] -translate-x-1/2 -translate-y-1/2 p-5'
			]}
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Pick a snooze time</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				In {options?.timezone ?? 'your timezone'}.
			</Dialog.Description>

			<DatePicker.Root bind:value={picked} granularity="minute" hourCycle={24}>
				<DatePicker.Label class="sr-only">Snooze until</DatePicker.Label>
				<DatePicker.Input
					class="flex h-8 w-full items-center gap-0.5 rounded-md border border-border bg-bg px-2 text-base text-text"
				>
					{#snippet children({ segments })}
						{#each segments as { part, value }, index (part + index)}
							<DatePicker.Segment {part} class="rounded-sm px-0.5 focus:bg-kbd focus:outline-none">
								{value}
							</DatePicker.Segment>
						{/each}
						<DatePicker.Trigger
							class="ml-auto grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-text"
							aria-label="Open calendar"
						>
							<Icon name="calendar" size={14} />
						</DatePicker.Trigger>
					{/snippet}
				</DatePicker.Input>
				<DatePicker.Content sideOffset={6} class="z-[70]">
					<DatePicker.Calendar class="rounded-lg border border-border bg-bg p-2.5 shadow-lg">
						{#snippet children({ months, weekdays })}
							<DatePicker.Header class="flex items-center justify-between pb-2">
								<DatePicker.PrevButton
									class="grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-text"
									aria-label="Previous month"
								>
									<Icon name="chevron-left" size={16} />
								</DatePicker.PrevButton>
								<DatePicker.Heading class="text-base font-medium" />
								<DatePicker.NextButton
									class="grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-text"
									aria-label="Next month"
								>
									<Icon name="chevron-right" size={16} />
								</DatePicker.NextButton>
							</DatePicker.Header>
							{#each months as month (month.value)}
								<DatePicker.Grid class="border-collapse">
									<DatePicker.GridHead>
										<DatePicker.GridRow class="flex">
											{#each weekdays as day (day)}
												<DatePicker.HeadCell
													class="grid size-8 place-items-center text-sm text-faint"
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
															class="grid size-8 place-items-center rounded-sm text-base text-text hover:bg-hover data-disabled:pointer-events-none data-outside-month:text-faint data-selected:bg-accent data-selected:text-bg data-unavailable:line-through"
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
				<button type="button" class={GHOST_BUTTON_CLASS} onclick={() => (pickerOpen = false)}>
					Cancel
				</button>
				<button
					type="button"
					class={OUTLINE_BUTTON_CLASS}
					disabled={!picked}
					onclick={confirmPicker}
				>
					Snooze
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
