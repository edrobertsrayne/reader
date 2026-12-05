<script lang="ts">
	import { fade } from 'svelte/transition';
	import type { Item } from '#lib/server/db/schema.ts';
	import { hasOriginal, hostname, readingTime, relativeTime } from '#lib/format.ts';
	import { ms, sharedName } from '#lib/motion.svelte.ts';
	import { snoozeTime } from '#lib/snooze.ts';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
	import { BADGE_CLASS } from '#lib/ui.ts';
	import SnoozeMenu from './SnoozeMenu.svelte';

	type Props = {
		item: Item;
		selected: boolean;
		bulkMode: boolean;
		bulkSelected: boolean;
		onselect: () => void;
		onopen: () => void;
		ondone: () => void;
		onpin: () => void;
		oninbox: () => void;
		onsnooze: (at: Date) => void;
		onbulkstart?: () => void;
		/** Rendered as one more row action; omitted where the row has no delete flow. */
		ondelete?: () => void;
		/** Escaped HTML with matching words marked; omitted outside search results. */
		titleHtml?: string;
		snippetHtml?: string | null;
		/** Shows the item's state and pinned flag, which search results need. */
		showState?: boolean;
		/** The list owns the `<li>` so it can animate it; search results keep the default. */
		root?: 'li' | 'div';
		/** The item is leaving the view: fill the state glyph and draw its check before it collapses. */
		leaving?: boolean;
		/** IANA zone used by the swipe-to-snooze tomorrow preset. */
		timezone?: string;
	};

	let {
		item,
		selected,
		bulkMode,
		bulkSelected,
		onselect,
		onopen,
		ondone,
		onpin,
		oninbox,
		onsnooze,
		onbulkstart,
		ondelete,
		titleHtml,
		snippetHtml,
		showState = false,
		root = 'li',
		leaving = false,
		timezone = ''
	}: Props = $props();

	const source = $derived(item.sourceName || item.siteName || hostname(item.url));
	const progress = $derived(Math.min(1, Math.max(0, item.progress)));
	const percent = $derived(Math.round(progress * 100));
	let menuOpen = $state(false);
	const actionsVisible = $derived(selected || menuOpen);
	const textAction =
		'flex h-[26px] shrink-0 items-center gap-1.5 rounded-md px-1.5 text-sm font-medium text-body hover:bg-hover hover:text-text focus:outline-none';
	const iconAction =
		'grid size-6 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none';

	const THRESHOLD = 96;
	let dragX = $state(0);
	let dragging = $state(false);
	let horizontal = $state(false);
	let startX = 0;
	let startY = 0;
	let suppressClick = false;
	let wasArmed = false;
	let everPending = $state(false);

	const pull = $derived(Math.min(1, Math.abs(dragX) / THRESHOLD));
	const armed = $derived(Math.abs(dragX) >= THRESHOLD);
	const zone = $derived(timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

	$effect(() => {
		if (item.extractStatus === 'pending') everPending = true;
	});

	$effect(() => {
		const nowArmed = armed;
		if (nowArmed && !wasArmed) navigator.vibrate?.(8);
		wasArmed = nowArmed;
	});

	function stateLabel(): string {
		if (item.extractStatus === 'failed') return "Couldn't extract";
		if (item.extractStatus === 'pending') return 'Extracting';
		if (item.state === 'done') return 'Done';
		if (item.state === 'snoozed') return 'Snoozed';
		return progress > 0 ? `${percent}% read` : 'Not started';
	}

	function rowTime(value: Date | string): string {
		const at = value instanceof Date ? value : new Date(value);
		const now = new Date();
		if (
			at.getFullYear() === now.getFullYear() &&
			at.getMonth() === now.getMonth() &&
			at.getDate() === now.getDate()
		) {
			return relativeTime(at);
		}
		return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(at);
	}

	function activate() {
		if (bulkMode) {
			onselect();
			return;
		}
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		onselect();
		onopen();
	}

	function pointerDown(event: PointerEvent) {
		if (bulkMode || event.pointerType === 'mouse') return;
		if (event.button !== 0) return;
		// The revealed Done button only exists below md, so don't start a gesture whose action is hidden.
		if (window.matchMedia('(min-width: 768px)').matches) return;

		startX = event.clientX;
		startY = event.clientY;
		dragging = true;
		horizontal = false;
	}

	function capturePointer(event: PointerEvent) {
		try {
			(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		} catch {
			// Synthetic pointers have no active capture; the gesture still works without it.
		}
	}

	function releasePointer(event: PointerEvent) {
		const target = event.currentTarget as HTMLElement | null;
		if (!target?.hasPointerCapture(event.pointerId)) return;
		target.releasePointerCapture(event.pointerId);
	}

	function pointerMove(event: PointerEvent) {
		if (!dragging || event.pointerType === 'mouse') return;

		const dx = event.clientX - startX;
		const dy = event.clientY - startY;

		if (!horizontal) {
			if (Math.abs(dx) < 8) return;
			// A mostly vertical gesture belongs to the list's scroll, not the row.
			if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
				dragging = false;
				dragX = 0;
				return;
			}
			horizontal = true;
			suppressClick = true;
			// Capture only now: once captured, Chrome dispatches the following click to the row,
			// which would swallow every tap if capture were taken on pointerdown.
			capturePointer(event);
		}

		// Past the threshold the row resists, so a long pull never feels unbounded.
		dragX =
			Math.abs(dx) > THRESHOLD
				? Math.sign(dx) * (THRESHOLD + (Math.abs(dx) - THRESHOLD) * 0.35)
				: dx;
	}

	function pointerUp(event: PointerEvent) {
		releasePointer(event);
		if (!dragging) return;
		dragging = false;
		if (!horizontal) {
			dragX = 0;
			return;
		}

		const pulled = dragX;
		const wasHorizontal = horizontal;
		horizontal = false;
		dragX = 0;
		suppressClick = true;
		// Let the click that follows pointerup finish before normal taps are accepted again.
		setTimeout(() => (suppressClick = false), 0);

		if (!wasHorizontal || Math.abs(pulled) < THRESHOLD) return;
		if (pulled < 0) completeSwipe();
		else completeSnooze();
	}

	function completeSwipe() {
		dragX = 0;
		if (item.state === 'done') oninbox();
		else ondone();
	}

	function completeSnooze() {
		dragX = 0;
		onsnooze(snoozeTime('tomorrow', new Date(), zone));
	}
</script>

<svelte:element
	this={root}
	class={[
		'group relative overflow-hidden border-b border-soft bg-bg',
		bulkSelected || selected ? 'bg-sel' : ''
	]}
	data-item-id={item.id}
	data-status={item.extractStatus}
	data-state={item.state}
	data-pinned={item.pinned}
	data-read={item.readAt ? 'true' : 'false'}
	data-leaving={leaving ? 'true' : undefined}
	data-testid="inbox-row"
>
	<div
		role="group"
		class={[
			'relative z-10 flex touch-pan-y items-center gap-2.5 px-[18px] py-3 md:min-h-16 md:px-5 md:py-2.5 lg:h-10 lg:min-h-0 lg:gap-2.5 lg:px-4 lg:py-0',
			bulkSelected ? 'bg-sel' : selected ? 'bg-sel' : 'bg-bg group-hover:bg-hover'
		]}
		style:transform={`translateX(${dragX}px)`}
		style:transition={dragging ? 'none' : 'transform var(--d-base) var(--ease-out)'}
		onpointerdown={pointerDown}
		onpointermove={pointerMove}
		onpointerup={pointerUp}
		onpointercancel={(event) => {
			releasePointer(event);
			dragging = false;
			horizontal = false;
			// A cancelled pointer produces no click, so don't swallow the next tap.
			suppressClick = false;
			dragX = 0;
		}}
	>
		{#if bulkMode}
			<span
				class={[
					'grid size-4 shrink-0 place-items-center rounded-sm border md:size-5',
					bulkSelected ? 'border-accent bg-accent text-bg' : 'border-border bg-bg text-transparent'
				]}
				aria-hidden="true"
			>
				<Icon name="check" size={12} />
			</span>
		{/if}

		{#if !bulkMode}
			<span
				class="absolute top-[22px] left-1.5 size-[5px] rounded-full lg:top-1/2 lg:-translate-y-1/2"
				class:bg-accent={!item.readAt}
				class:bg-transparent={item.readAt}
				aria-hidden="true"
			></span>

			<svg
				role="img"
				aria-label={stateLabel()}
				width="14"
				height="14"
				viewBox="0 0 14 14"
				class="mt-0.5 shrink-0 self-start md:mt-1 lg:mt-0 lg:self-center"
				class:fx-tick={leaving}
				data-on={leaving ? 'true' : undefined}
			>
				{#if leaving}
					<circle cx="7" cy="7" r="7" class="fill-success" />
					<path
						d="M4 7.2l2 2 4-4.2"
						fill="none"
						class="stroke-bg"
						stroke-width="1.6"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				{:else if item.extractStatus === 'failed'}
					<circle cx="7" cy="7" r="7" class="fill-danger" />
					<path d="M7 3.4v4.3" class="stroke-bg" stroke-width="1.5" stroke-linecap="round" />
					<circle cx="7" cy="10.6" r="0.9" class="fill-bg" />
				{:else if item.state === 'done'}
					<circle cx="7" cy="7" r="7" class="fill-success" />
					<path
						d="M4 7.2l2 2 4-4.2"
						fill="none"
						class="stroke-bg"
						stroke-width="1.6"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				{:else if item.state === 'snoozed'}
					<circle cx="7" cy="7" r="7" class="fill-warning" />
					<path
						d="M7 3.8v3.5l2.2 1.4"
						fill="none"
						class="stroke-bg"
						stroke-width="1.4"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				{:else}
					<circle
						cx="7"
						cy="7"
						r="6"
						fill="none"
						class={progress > 0 ? 'stroke-accent' : 'stroke-faint'}
						stroke-width="1.5"
						stroke-dasharray={item.extractStatus === 'pending' ? '2 2.2' : 'none'}
					/>
					{#if progress > 0}
						<circle
							cx="7"
							cy="7"
							r="2.5"
							fill="none"
							class="stroke-accent"
							stroke-width="5"
							stroke-dasharray={`${(progress * 15.71).toFixed(2)} 15.71`}
							transform="rotate(-90 7 7)"
							data-testid="row-progress"
							data-progress={progress}
						/>
					{/if}
				{/if}
			</svg>
		{/if}

		<button
			type="button"
			class="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left focus:outline-none lg:flex-row lg:items-center lg:gap-2.5"
			onclick={activate}
			aria-current={selected ? 'true' : undefined}
			aria-pressed={bulkMode ? bulkSelected : undefined}
		>
			<span
				class={[
					'line-clamp-2 max-w-full text-md leading-[1.3] md:line-clamp-1 lg:max-w-[52%] lg:shrink-0 lg:truncate',
					item.readAt ? 'font-normal text-body' : 'font-semibold text-text'
				]}
				style:view-transition-name={sharedName(item.id, 'title')}
			>
				{#if titleHtml !== undefined}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- server-escaped, only <mark> added -->
					{@html titleHtml}
				{:else if item.extractStatus === 'pending' && !item.title}
					<span class="fx-skel mt-1 block h-4 w-2/3" aria-hidden="true"></span>
				{:else if everPending && item.extractStatus !== 'pending'}
					<span in:fade={{ duration: ms(240) }} class="block truncate">
						{item.title || hostname(item.url)}
					</span>
				{:else}
					{item.title || hostname(item.url)}
				{/if}
			</span>

			{#if item.extractStatus === 'failed'}
				<span
					class="max-w-full truncate text-base text-danger md:hidden lg:block lg:min-w-0 lg:flex-1"
				>
					Couldn't extract — open the original or try harder
				</span>
			{:else if item.excerpt}
				<span
					class="max-w-full truncate text-base text-muted md:hidden lg:block lg:min-w-0 lg:flex-1"
				>
					{#if everPending}
						<span in:fade={{ duration: ms(240) }}>{item.excerpt}</span>
					{:else}
						{item.excerpt}
					{/if}
				</span>
			{:else if item.extractStatus === 'pending'}
				<span
					class="mt-1 max-w-full text-base md:hidden lg:block lg:min-w-0 lg:flex-1"
					aria-hidden="true"
				>
					<span class="fx-skel block h-3 w-2/5"></span>
				</span>
			{/if}

			{#if snippetHtml}
				<span class="truncate text-base text-faint" data-testid="search-snippet">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- server-escaped, only <mark> added -->
					{@html snippetHtml}
				</span>
			{/if}

			<span class="mt-0.5 flex w-full min-w-0 items-center gap-1.5 text-sm text-muted lg:hidden">
				<span class="shrink-0" style:view-transition-name={sharedName(item.id, 'icon')}>
					<FeedIcon
						name={source}
						faviconUrl={item.sourceName ? `/api/items/${item.id}/favicon` : null}
						size={14}
					/>
				</span>
				<span class="min-w-0 shrink truncate">{source}</span>
				{#if item.extractStatus === 'failed'}
					<span class="hidden shrink-0 text-danger md:inline">
						·&nbsp;Couldn't extract — open the original or try harder
					</span>
				{:else if item.excerpt}
					<span class="hidden min-w-0 flex-1 truncate md:block">
						<span class="text-muted">·</span>&nbsp;{item.excerpt}
					</span>
				{:else if item.extractStatus === 'pending'}
					<span class="hidden min-w-0 flex-1 md:block" aria-hidden="true">
						<span class="fx-skel block h-2.5 w-24"></span>
					</span>
				{/if}
				<span class="shrink-0">·</span>
				<span class="shrink-0">
					{#if item.extractStatus === 'pending'}
						Extracting…
					{:else if item.extractStatus === 'failed'}
						—
					{:else}
						{readingTime(item.wordCount)}
					{/if}
				</span>
				<span class="flex-1"></span>
				<span class="shrink-0">{rowTime(item.enteredInboxAt)}</span>
			</span>
		</button>

		<div
			class={[
				'hidden shrink-0 items-center gap-1.5 lg:flex',
				selected || menuOpen ? 'invisible' : 'group-focus-within:invisible group-hover:invisible'
			]}
		>
			{#if showState}
				<span class={[BADGE_CLASS, 'text-muted']} data-testid="row-state">
					{item.state === 'inbox' ? 'Inbox' : item.state === 'snoozed' ? 'Snoozed' : 'Done'}
				</span>
				{#if item.pinned}
					<span class={[BADGE_CLASS, 'text-accent']} data-testid="row-pinned">Pinned</span>
				{/if}
			{/if}
			<span
				class="flex h-[22px] max-w-[180px] shrink-0 items-center gap-1.5 rounded-full border border-border px-2 text-sm text-body"
			>
				<span class="shrink-0" style:view-transition-name={sharedName(item.id, 'icon')}>
					<FeedIcon
						name={source}
						faviconUrl={item.sourceName ? `/api/items/${item.id}/favicon` : null}
						size={14}
					/>
				</span>
				<span class="truncate">{source}</span>
			</span>
			<span class="w-12 shrink-0 text-right text-sm text-muted tabular-nums">
				{#if item.extractStatus === 'pending'}
					Extracting…
				{:else if item.extractStatus === 'failed'}
					—
				{:else}
					{readingTime(item.wordCount)}
				{/if}
			</span>
			{#if item.state === 'done' && item.doneReason === 'auto'}
				<span class="shrink-0 text-sm text-faint" data-testid="auto-done">auto-done</span>
			{/if}
			<span class="w-[52px] shrink-0 text-right text-sm text-muted">
				{rowTime(item.enteredInboxAt)}
			</span>
		</div>

		{#if !bulkMode}
			<div
				class={[
					'absolute top-1/2 right-3 hidden -translate-y-1/2 items-center gap-0.5 lg:flex',
					actionsVisible
						? 'opacity-100'
						: 'pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100'
				]}
			>
				{#if item.state === 'done'}
					<button
						type="button"
						class={textAction}
						aria-label="Move to inbox"
						title="Move to inbox"
						data-triage="inbox"
						onclick={oninbox}
					>
						Inbox
					</button>
				{:else}
					<button
						type="button"
						class={textAction}
						aria-label="Mark done"
						title="Done (e)"
						data-triage="done"
						onclick={ondone}
					>
						Done
						<kbd>E</kbd>
					</button>
				{/if}

				<SnoozeMenu
					id={`snooze-${item.id}`}
					onselect={onsnooze}
					onOpenChange={(next: boolean) => (menuOpen = next)}
					class={textAction}
					ariaLabel="Snooze"
					itemTitle={item.title || hostname(item.url)}
					sourceName={source}
					title="Snooze (b)"
				>
					Snooze
					<kbd>B</kbd>
				</SnoozeMenu>

				<button
					type="button"
					class={[textAction, item.pinned && 'text-accent']}
					aria-label={item.pinned ? 'Unpin' : 'Pin'}
					aria-pressed={item.pinned}
					title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
					data-triage="pin"
					onclick={onpin}
				>
					{item.pinned ? 'Unpin' : 'Pin'}
					<kbd>P</kbd>
				</button>

				<button
					type="button"
					class={textAction}
					aria-label="Open"
					title="Open (o)"
					onclick={() => {
						onselect();
						onopen();
					}}
				>
					Open
					<kbd>↵</kbd>
				</button>

				{#if onbulkstart}
					<button
						type="button"
						class={iconAction}
						aria-label="Select"
						title="Select (x)"
						data-triage="select"
						onclick={onbulkstart}
					>
						<Icon name="select" size={14} />
					</button>
				{/if}

				{#if ondelete}
					<button
						type="button"
						class={iconAction}
						aria-label="Delete"
						title="Delete…"
						data-triage="delete"
						onclick={ondelete}
					>
						<Icon name="trash" size={14} />
					</button>
				{/if}

				{#if hasOriginal(item.url)}
					<a
						href={item.url}
						target="_blank"
						rel="noopener noreferrer external"
						class={iconAction}
						aria-label="Open original"
						title="Open original (v)"
					>
						<Icon name="external" size={14} />
					</a>
				{/if}
			</div>
		{/if}
	</div>

	{#if !bulkMode}
		<button
			type="button"
			class="absolute inset-y-0 right-0 z-0 flex w-full items-center justify-end bg-success text-bg md:hidden"
			style:opacity={dragX < 0 ? Math.min(1, pull * 1.6) : 0}
			aria-label={item.state === 'done' ? 'Move to inbox' : 'Done'}
			tabindex="-1"
			onclick={completeSwipe}
		>
			<div class="flex justify-center" style:width={`${Math.abs(dragX)}px`}>
				<div
					class={['flex flex-col items-center gap-1', armed && dragX < 0 && 'fx-popping']}
					style:transform={`scale(${0.7 + 0.3 * pull})`}
					aria-hidden="true"
				>
					<Icon name={item.state === 'done' ? 'inbox' : 'check'} size={22} />
					<span class="px-1 text-center text-sm font-semibold" style:opacity={pull > 0.6 ? 1 : 0}>
						{item.state === 'done' ? 'Move to inbox' : 'Done'}
					</span>
				</div>
			</div>
		</button>

		<button
			type="button"
			class="absolute inset-y-0 left-0 z-0 flex w-full items-center justify-start bg-warning text-bg md:hidden"
			style:opacity={dragX > 0 ? Math.min(1, pull * 1.6) : 0}
			aria-label="Snooze until tomorrow"
			tabindex="-1"
			onclick={completeSnooze}
		>
			<div class="flex justify-center" style:width={`${Math.abs(dragX)}px`}>
				<div
					class={['flex flex-col items-center gap-1', armed && dragX > 0 && 'fx-popping']}
					style:transform={`scale(${0.7 + 0.3 * pull})`}
					aria-hidden="true"
				>
					<Icon name="clock" size={22} />
					<span class="px-1 text-center text-sm font-semibold" style:opacity={pull > 0.6 ? 1 : 0}>
						Snooze
					</span>
				</div>
			</div>
		</button>
	{/if}
</svelte:element>
