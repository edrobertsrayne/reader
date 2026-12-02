<script lang="ts">
	import { Dialog, DropdownMenu } from 'bits-ui';
	import {
		ALERT_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		ICON_BUTTON_CLASS,
		INPUT_CLASS,
		MENU_CONTENT_CLASS,
		MENU_ITEM_CLASS,
		OUTLINE_BUTTON_CLASS
	} from '#lib/ui.ts';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { showUndoToast } from '#lib/triage-client.ts';
	import Icon from './Icon.svelte';

	type FeedInfo = {
		id: string;
		kind: 'rss' | 'email';
		title: string;
		customTitle: string | null;
		siteUrl: string | null;
		url: string;
		errorCount: number;
		lastError: string | null;
		autoDoneDays: number | null;
	};

	type Props = { feed: FeedInfo };
	let { feed }: Props = $props();

	let renameOpen = $state(false);
	let errorsOpen = $state(false);
	let name = $state('');
	let pending = $state(false);
	let error = $state<string | null>(null);

	const autoDoneOptions = [7, 14, 30, 60, 90];

	async function post(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
		try {
			const response = await fetch(`/api/feeds/${feed.id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				const data = (await response.json()) as { message?: string };
				error = data.message || 'That did not work.';
				return null;
			}
			return (await response.json()) as Record<string, unknown>;
		} catch {
			error = 'That did not work.';
			return null;
		}
	}

	function openRename() {
		name = feed.customTitle ?? feed.title;
		error = null;
		renameOpen = true;
	}

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		pending = true;
		const result = await post({ action: 'rename', title: name });
		pending = false;
		if (!result) return;

		renameOpen = false;
		await invalidateAll();
	}

	async function setAutoDone(days: number | null) {
		const result = await post({ action: 'auto-done', days });
		if (result) await invalidateAll();
	}

	async function markAllDone() {
		const result = await post({ action: 'done-all' });
		if (!result) return;

		const token = typeof result.undoToken === 'string' ? result.undoToken : null;
		showUndoToast('Marked feed items done', token);
		await invalidateAll();
	}

	async function unsubscribe() {
		const result = await post({ action: 'unsubscribe' });
		if (!result) return;

		const token = typeof result.undoToken === 'string' ? result.undoToken : null;
		showUndoToast(
			feed.kind === 'email'
				? `Unsubscribed from ${feed.customTitle ?? feed.title}. Future email from this sender will be dropped.`
				: `Unsubscribed from ${feed.customTitle ?? feed.title}`,
			token
		);
		await goto(resolve('/(app)'));
		await invalidateAll();
	}

	function openSite() {
		window.open(feed.siteUrl ?? feed.url, '_blank', 'noopener,noreferrer');
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class={[ICON_BUTTON_CLASS, 'text-md']}
		aria-label="Feed menu"
		title="Feed menu"
		data-testid="feed-menu"
	>
		⋯
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content align="end" sideOffset={6} class={[MENU_CONTENT_CLASS, 'w-[236px]']}>
			<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={openRename}>Rename</DropdownMenu.Item>

			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading class="px-2 pt-2 pb-1 section-label">
					Auto-done
				</DropdownMenu.GroupHeading>
				{#each autoDoneOptions as days (days)}
					<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void setAutoDone(days)}>
						{days} days
						{#if feed.autoDoneDays === days}
							<Icon name="check" size={14} class="ml-auto text-accent" />
						{/if}
					</DropdownMenu.Item>
				{/each}
				<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void setAutoDone(null)}>
					Off
					{#if feed.autoDoneDays === null}
						<Icon name="check" size={14} class="ml-auto text-accent" />
					{/if}
				</DropdownMenu.Item>
			</DropdownMenu.Group>

			{#if feed.kind === 'rss' || feed.siteUrl}
				<DropdownMenu.Separator class="my-1 h-px bg-border" />
				<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={openSite}>Open site</DropdownMenu.Item>
				{#if feed.kind === 'rss'}
					<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => (errorsOpen = true)}>
						View errors
						{#if feed.errorCount > 0}
							<span class="ml-auto rounded-full bg-danger px-1.5 text-sm font-bold text-bg">
								{feed.errorCount}
							</span>
						{/if}
					</DropdownMenu.Item>
				{/if}
			{/if}

			<DropdownMenu.Separator class="my-1 h-px bg-border" />
			<DropdownMenu.Item class={MENU_ITEM_CLASS} onSelect={() => void markAllDone()}>
				Mark all done
			</DropdownMenu.Item>
			<DropdownMenu.Item
				class={[MENU_ITEM_CLASS, 'text-danger']}
				onSelect={() => void unsubscribe()}
			>
				Unsubscribe
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<Dialog.Root bind:open={renameOpen}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class="fixed top-[20%] left-1/2 z-50 w-[min(400px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Rename feed</Dialog.Title>
			<form class="mt-4" onsubmit={rename}>
				<label for="feed-name" class="mb-1 block text-sm font-medium text-muted">Name</label>
				<input id="feed-name" bind:value={name} maxlength="120" class={INPUT_CLASS} />
				{#if error}
					<p class="mt-2 text-base text-danger" role="alert">{error}</p>
				{/if}
				<div class="mt-4 flex justify-end gap-2">
					<Dialog.Close class={GHOST_BUTTON_CLASS}>Cancel</Dialog.Close>
					<button
						type="submit"
						disabled={pending || name.trim().length === 0}
						class={OUTLINE_BUTTON_CLASS}
					>
						{pending ? 'Saving…' : 'Save'}
					</button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<Dialog.Root bind:open={errorsOpen}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class="fixed top-[20%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
			data-testid="feed-errors"
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Feed errors</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				{feed.errorCount > 0
					? `The last ${feed.errorCount} poll${feed.errorCount === 1 ? '' : 's'} failed.`
					: 'This feed has no errors.'}
			</Dialog.Description>
			{#if feed.lastError}
				<p class={[ALERT_CLASS, 'mt-3']} role="alert">
					{feed.lastError}
				</p>
			{/if}
			<div class="mt-4 flex justify-end">
				<Dialog.Close class={OUTLINE_BUTTON_CLASS}>Close</Dialog.Close>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
