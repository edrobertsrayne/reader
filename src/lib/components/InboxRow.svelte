<script lang="ts">
	import type { Item } from '#lib/server/db/schema.ts';
	import { hostname, readingTime, relativeTime } from '#lib/format.ts';
	import FeedIcon from './FeedIcon.svelte';
	import Icon from './Icon.svelte';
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
		/** Escaped HTML with matching words marked; omitted outside search results. */
		titleHtml?: string;
		snippetHtml?: string | null;
		/** Shows the item's state and pinned flag, which search results need. */
		showState?: boolean;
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
		titleHtml,
		snippetHtml,
		showState = false
	}: Props = $props();

	const source = $derived(item.sourceName || item.siteName || hostname(item.url));
	const progress = $derived(Math.min(1, Math.max(0, item.progress)));
	const actionClass =
		'grid size-8 place-items-center rounded-full text-muted hover:bg-hover hover:text-text focus:outline-none';
	let menuOpen = $state(false);
</script>

<li
	class={[
		'group relative border-b border-border',
		bulkSelected ? 'bg-sel' : selected ? 'bg-sel' : 'hover:bg-hover'
	]}
	data-item-id={item.id}
	data-status={item.extractStatus}
	data-state={item.state}
	data-pinned={item.pinned}
	data-testid="inbox-row"
>
	{#if selected && !bulkMode}
		<span class="absolute inset-y-0 left-0 w-[3px] rounded-r bg-accent" aria-hidden="true"></span>
	{/if}

	<button
		type="button"
		class="flex w-full items-center gap-4 py-3 pr-5 pl-5 text-left group-hover:pr-20 focus:outline-none max-md:pr-36"
		onclick={() => {
			onselect();
			if (!bulkMode) onopen();
		}}
		aria-current={selected ? 'true' : undefined}
		aria-pressed={bulkMode ? bulkSelected : undefined}
	>
		{#if bulkMode}
			<span
				class={[
					'grid size-4 shrink-0 place-items-center rounded border',
					bulkSelected ? 'border-accent bg-accent text-bg' : 'border-border bg-bg text-transparent'
				]}
				aria-hidden="true"
			>
				<Icon name="check" size={11} />
			</span>
		{/if}

		<div class="min-w-0 flex-1">
			<div class="flex items-center gap-2 text-[12px] text-muted">
				<FeedIcon
					name={source}
					faviconUrl={item.sourceName ? `/api/items/${item.id}/favicon` : null}
					size={16}
				/>
				<span class="truncate font-medium text-body">{source}</span>
				<span class="shrink-0">· {relativeTime(item.enteredInboxAt)}</span>
				{#if item.state === 'done' && item.doneReason === 'auto'}
					<span class="shrink-0 text-faint" data-testid="auto-done">auto-done</span>
				{/if}
				{#if showState}
					<span
						class="shrink-0 rounded border border-border px-1 py-px text-[10px] font-medium tracking-wide text-muted uppercase"
						data-testid="row-state"
					>
						{item.state === 'inbox' ? 'Inbox' : item.state === 'snoozed' ? 'Snoozed' : 'Done'}
					</span>
					{#if item.pinned}
						<span
							class="shrink-0 rounded border border-border px-1 py-px text-[10px] font-medium tracking-wide text-accent uppercase"
							data-testid="row-pinned"
						>
							Pinned
						</span>
					{/if}
				{:else if item.pinned}
					<Icon name="pin" size={11} class="shrink-0 text-accent" />
				{/if}
			</div>

			<div class="mt-0.5 truncate">
				<span class="text-[15px] font-semibold text-text">
					{#if titleHtml !== undefined}
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- server-escaped, only <mark> added -->
						{@html titleHtml}
					{:else}
						{item.title || hostname(item.url)}
					{/if}
				</span>
				{#if snippetHtml === undefined}
					{#if item.extractStatus === 'failed'}
						<span class="text-[13px] text-accent"> — couldn't extract</span>
					{:else if item.excerpt}
						<span class="text-[14px] text-faint"> — {item.excerpt}</span>
					{/if}
				{:else if item.extractStatus === 'failed'}
					<span class="text-[13px] text-accent"> — couldn't extract</span>
				{/if}
			</div>

			{#if snippetHtml}
				<div class="mt-0.5 truncate text-[13px] text-faint" data-testid="search-snippet">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- server-escaped, only <mark> added -->
					{@html snippetHtml}
				</div>
			{/if}
		</div>

		<div
			class="flex w-16 shrink-0 flex-col items-end gap-1 text-[12px] text-faint group-hover:invisible"
		>
			{#if item.extractStatus === 'pending'}
				<span class="truncate text-[11px]">Extracting…</span>
			{:else if item.extractStatus === 'failed'}
				<span>—</span>
			{:else}
				<span>{readingTime(item.wordCount)}</span>
			{/if}
			<span class="h-1 w-full overflow-hidden rounded bg-border" aria-hidden="true">
				<span
					class="block h-full rounded bg-accent"
					style:width={`${progress * 100}%`}
					data-testid="row-progress"
				></span>
			</span>
		</div>

		{#if item.leadImageUrl}
			<img
				src={item.leadImageUrl}
				alt=""
				loading="lazy"
				decoding="async"
				referrerpolicy="no-referrer"
				class="hidden h-12 w-[72px] shrink-0 rounded object-cover md:block"
			/>
		{/if}
	</button>

	<div
		class={[
			'absolute top-1/2 right-4 -translate-y-1/2 items-center gap-0.5 rounded-full border border-border bg-bg p-0.5 shadow-sm',
			menuOpen ? 'flex' : 'hidden group-focus-within:flex group-hover:flex max-md:flex'
		]}
	>
		{#if item.state === 'done'}
			<button
				type="button"
				class={actionClass}
				aria-label="Move to inbox"
				title="Move to inbox"
				data-triage="inbox"
				onclick={oninbox}
			>
				<Icon name="inbox" size={17} />
			</button>
		{:else}
			<button
				type="button"
				class={actionClass}
				aria-label="Mark done"
				title="Done (e)"
				data-triage="done"
				onclick={ondone}
			>
				<Icon name="check" size={17} />
			</button>
		{/if}

		<SnoozeMenu
			id={`snooze-${item.id}`}
			onselect={onsnooze}
			onOpenChange={(next: boolean) => (menuOpen = next)}
			class={actionClass}
			ariaLabel="Snooze"
			title="Snooze (b)"
		>
			<Icon name="clock" size={17} />
		</SnoozeMenu>

		<button
			type="button"
			class={[actionClass, item.pinned && 'text-accent']}
			aria-label={item.pinned ? 'Unpin' : 'Pin'}
			aria-pressed={item.pinned}
			title={item.pinned ? 'Unpin (p)' : 'Pin (p)'}
			data-triage="pin"
			onclick={onpin}
		>
			<Icon name="pin" size={17} />
		</button>

		{#if onbulkstart}
			<button
				type="button"
				class={actionClass}
				aria-label="Select"
				title="Select (x)"
				data-triage="select"
				onclick={onbulkstart}
			>
				<Icon name="select" size={17} />
			</button>
		{/if}

		<button
			type="button"
			class={[actionClass, 'max-md:hidden']}
			aria-label="Open"
			title="Open (o)"
			onclick={() => {
				onselect();
				onopen();
			}}
		>
			<Icon name="arrow-right" size={17} />
		</button>

		<a
			href={item.url}
			target="_blank"
			rel="noopener noreferrer external"
			class={[actionClass, 'max-md:hidden']}
			aria-label="Open original"
			title="Open original (v)"
		>
			<Icon name="external" size={17} />
		</a>
	</div>
</li>
