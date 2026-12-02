<script lang="ts">
	import { Dialog, DropdownMenu } from 'bits-ui';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { showUndoToast } from '#lib/triage-client.ts';

	type FeedInfo = {
		id: string;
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
		showUndoToast(`Unsubscribed from ${feed.customTitle ?? feed.title}`, token);
		await goto(resolve('/(app)'));
		await invalidateAll();
	}

	function openSite() {
		window.open(feed.siteUrl ?? feed.url, '_blank', 'noopener,noreferrer');
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="grid size-8 place-items-center rounded-md text-[15px] text-muted hover:bg-hover hover:text-text focus:outline-none"
		aria-label="Feed menu"
		title="Feed menu"
		data-testid="feed-menu"
	>
		⋯
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			align="end"
			sideOffset={6}
			class="z-50 w-[236px] rounded-lg border border-border bg-bg p-1 shadow-lg"
		>
			<DropdownMenu.Item
				class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
				onSelect={openRename}
			>
				Rename
			</DropdownMenu.Item>

			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading
					class="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase"
				>
					Auto-done
				</DropdownMenu.GroupHeading>
				{#each autoDoneOptions as days (days)}
					<DropdownMenu.Item
						class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
						onSelect={() => void setAutoDone(days)}
					>
						{days} days
						{#if feed.autoDoneDays === days}
							<span class="ml-auto text-accent">✓</span>
						{/if}
					</DropdownMenu.Item>
				{/each}
				<DropdownMenu.Item
					class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
					onSelect={() => void setAutoDone(null)}
				>
					Off
					{#if feed.autoDoneDays === null}
						<span class="ml-auto text-accent">✓</span>
					{/if}
				</DropdownMenu.Item>
			</DropdownMenu.Group>

			<DropdownMenu.Separator class="my-1 h-px bg-border" />
			<DropdownMenu.Item
				class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
				onSelect={openSite}
			>
				Open site
			</DropdownMenu.Item>
			<DropdownMenu.Item
				class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
				onSelect={() => (errorsOpen = true)}
			>
				View errors
				{#if feed.errorCount > 0}
					<span class="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-bold text-bg">
						{feed.errorCount}
					</span>
				{/if}
			</DropdownMenu.Item>

			<DropdownMenu.Separator class="my-1 h-px bg-border" />
			<DropdownMenu.Item
				class="flex h-8 items-center rounded-md px-2 text-[12px] text-text outline-none select-none data-highlighted:bg-hover"
				onSelect={() => void markAllDone()}
			>
				Mark all done
			</DropdownMenu.Item>
			<DropdownMenu.Item
				class="flex h-8 items-center rounded-md px-2 text-[12px] text-accent outline-none select-none data-highlighted:bg-hover"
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
			class="fixed top-[20%] left-1/2 z-50 w-[min(400px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
		>
			<Dialog.Title class="text-[15px] font-semibold tracking-tight">Rename feed</Dialog.Title>
			<form class="mt-4" onsubmit={rename}>
				<label for="feed-name" class="mb-1 block text-[11px] font-medium text-muted">Name</label>
				<input
					id="feed-name"
					bind:value={name}
					maxlength="120"
					class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text focus:border-accent focus:ring-0 focus:outline-none"
				/>
				{#if error}
					<p class="mt-2 text-[12px] text-accent" role="alert">{error}</p>
				{/if}
				<div class="mt-4 flex justify-end gap-2">
					<Dialog.Close
						class="h-8 rounded-md px-3 text-[12px] font-medium text-muted hover:bg-hover hover:text-text focus:outline-none"
					>
						Cancel
					</Dialog.Close>
					<button
						type="submit"
						disabled={pending || name.trim().length === 0}
						class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-50"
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
			class="fixed top-[20%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
			data-testid="feed-errors"
		>
			<Dialog.Title class="text-[15px] font-semibold tracking-tight">Feed errors</Dialog.Title>
			<Dialog.Description class="mt-1 text-[12px] text-muted">
				{feed.errorCount > 0
					? `The last ${feed.errorCount} poll${feed.errorCount === 1 ? '' : 's'} failed.`
					: 'This feed has no errors.'}
			</Dialog.Description>
			{#if feed.lastError}
				<p
					class="mt-3 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] text-accent"
					role="alert"
				>
					{feed.lastError}
				</p>
			{/if}
			<div class="mt-4 flex justify-end">
				<Dialog.Close
					class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none"
				>
					Close
				</Dialog.Close>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
