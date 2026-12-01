<script lang="ts">
	import type { Item } from '#lib/server/db/schema.ts';
	import { hostname, initial, readingTime, relativeTime } from '#lib/format.ts';

	type Props = {
		item: Item;
		selected: boolean;
		onselect: () => void;
		onopen: () => void;
	};

	let { item, selected, onselect, onopen }: Props = $props();

	const source = $derived(item.siteName || hostname(item.url));
	const progress = $derived(Math.min(1, Math.max(0, item.progress)));
</script>

<li
	class={['group relative border-b border-border', selected ? 'bg-sel' : 'hover:bg-hover']}
	data-item-id={item.id}
	data-status={item.extractStatus}
	data-testid="inbox-row"
>
	{#if selected}
		<span class="absolute inset-y-0 left-0 w-[3px] rounded-r bg-accent" aria-hidden="true"></span>
	{/if}

	<button
		type="button"
		class="flex w-full items-center gap-4 px-5 py-3 text-left focus:outline-none"
		onclick={() => {
			onselect();
			onopen();
		}}
		aria-current={selected ? 'true' : undefined}
	>
		<div class="min-w-0 flex-1">
			<div class="flex items-center gap-2 text-[12px] text-muted">
				<span
					class="grid size-4 shrink-0 place-items-center rounded bg-accent text-[9px] font-bold text-bg"
					aria-hidden="true"
				>
					{initial(source)}
				</span>
				<span class="truncate font-medium text-body">{source}</span>
				<span class="shrink-0">· {relativeTime(item.enteredInboxAt)}</span>
			</div>

			<div class="mt-0.5 truncate">
				<span class="text-[15px] font-semibold text-text">
					{item.title || hostname(item.url)}
				</span>
				{#if item.extractStatus === 'failed'}
					<span class="text-[13px] text-accent"> — couldn't extract</span>
				{:else if item.excerpt}
					<span class="text-[14px] text-faint"> — {item.excerpt}</span>
				{/if}
			</div>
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
		class="absolute top-1/2 right-5 hidden -translate-y-1/2 items-center gap-0.5 rounded-full border border-border bg-bg p-0.5 shadow-sm group-focus-within:flex group-hover:flex"
	>
		<button
			type="button"
			class="grid size-8 place-items-center rounded-full text-muted hover:bg-hover hover:text-text focus:outline-none"
			aria-label="Open"
			title="Open (o)"
			onclick={() => {
				onselect();
				onopen();
			}}
		>
			<svg
				viewBox="0 0 24 24"
				class="size-[18px]"
				fill="none"
				stroke="currentColor"
				stroke-width="1.75"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M5 12h14M13 6l6 6-6 6" />
			</svg>
		</button>
		<a
			href={item.url}
			target="_blank"
			rel="noopener noreferrer external"
			class="grid size-8 place-items-center rounded-full text-muted hover:bg-hover hover:text-text focus:outline-none"
			aria-label="Open original"
			title="Open original (v)"
		>
			<svg
				viewBox="0 0 24 24"
				class="size-[18px]"
				fill="none"
				stroke="currentColor"
				stroke-width="1.75"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
			</svg>
		</a>
	</div>
</li>
