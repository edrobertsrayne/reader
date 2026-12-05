<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import { untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { relativeTime } from '#lib/format.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import {
		ALERT_CLASS,
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		INPUT_CLASS,
		NOTICE_CLASS,
		OUTLINE_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let timezone = $state(untrack(() => data.settings.timezone));
	let status = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let message = $state('');

	async function signOut() {
		const result = await authClient.signOut();
		if (result.error) {
			toast.error('Could not sign out.');
			return;
		}
		await goto(resolve('/login'));
	}

	async function save() {
		status = 'saving';
		message = '';

		try {
			const response = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ timezone })
			});

			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { message?: string } | null;
				status = 'error';
				message = body?.message ?? 'Could not save the timezone.';
				return;
			}

			status = 'saved';
			message = 'Saved.';
		} catch {
			status = 'error';
			message = 'Could not save the timezone.';
		}
	}

	function useBrowserTimezone() {
		timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		void save();
	}

	let regenerateOpen = $state(false);
	let regenerating = $state(false);
	let regenerateError = $state('');

	async function copyAddress(address: string) {
		try {
			await navigator.clipboard.writeText(address);
			toast('Address copied');
		} catch {
			toast.error('Could not copy the address.');
		}
	}

	async function regenerate() {
		regenerating = true;
		regenerateError = '';
		try {
			const response = await fetch('/api/settings/inbound', { method: 'POST' });
			if (!response.ok) {
				regenerateError = 'Could not create a new address.';
				return;
			}
			regenerateOpen = false;
			await invalidateAll();
		} catch {
			regenerateError = 'Could not create a new address.';
		} finally {
			regenerating = false;
		}
	}

	async function unblock(messageId: string) {
		try {
			const response = await fetch('/api/settings/inbound/unblock', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ messageId })
			});
			if (!response.ok) throw new Error('unblock failed');
			toast('Sender unblocked');
			await invalidateAll();
		} catch {
			toast.error('Could not unblock that sender.');
		}
	}
</script>

<svelte:head>
	<title>Settings · {APP_NAME}</title>
</svelte:head>

<div class="mx-auto max-w-[560px] px-5 py-8">
	<h2 class="text-lg font-semibold tracking-tight text-text">Settings</h2>
	<p class="mt-1 text-base text-muted">
		Snooze presets are calculated in this timezone, including across daylight-saving changes.
	</p>

	<form
		class="mt-6 rounded-lg border border-border bg-bg p-4"
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
	>
		<label class="block text-base font-medium text-text" for="timezone">Timezone</label>
		<input
			id="timezone"
			name="timezone"
			bind:value={timezone}
			list="timezone-options"
			autocomplete="off"
			spellcheck="false"
			class={[INPUT_CLASS, 'mt-1.5 font-mono']}
		/>
		<datalist id="timezone-options">
			<option value="Europe/London"></option>
			<option value="Europe/Berlin"></option>
			<option value="America/New_York"></option>
			<option value="America/Los_Angeles"></option>
			<option value="Asia/Tokyo"></option>
			<option value="Australia/Sydney"></option>
		</datalist>

		<div class="mt-3 flex items-center gap-2">
			<button type="submit" disabled={status === 'saving'} class={OUTLINE_BUTTON_CLASS}>
				Save
			</button>
			<button type="button" class={GHOST_BUTTON_CLASS} onclick={useBrowserTimezone}>
				Use this browser's timezone
			</button>
			{#if message}
				<span
					class="ml-auto text-base"
					class:text-accent={status === 'saved'}
					class:text-muted={status !== 'saved'}
					role="status"
				>
					{message}
				</span>
			{/if}
		</div>
	</form>

	{#if data.inbound}
		<section class="mt-6 rounded-lg border border-border bg-bg p-4" data-testid="inbound-email">
			<h3 class="text-base font-medium text-text">Email</h3>
			<p class="mt-1 text-base text-muted">
				Subscribe to newsletters with this address, or set it as a Gmail auto-forward target. Each
				sender becomes a feed.
			</p>

			{#if data.inbound.address}
				<div class="mt-3 flex items-center gap-2">
					<input
						readonly
						aria-label="Your email address"
						value={data.inbound.address}
						data-testid="inbound-address"
						class={[INPUT_CLASS, 'font-mono']}
						onfocus={(event) => event.currentTarget.select()}
					/>
					<button
						type="button"
						class={OUTLINE_BUTTON_CLASS}
						onclick={() => void copyAddress(data.inbound.address ?? '')}
					>
						Copy
					</button>
					<button
						type="button"
						class={GHOST_BUTTON_CLASS}
						onclick={() => {
							regenerateError = '';
							regenerateOpen = true;
						}}
					>
						Regenerate
					</button>
				</div>
				<p class="mt-2 text-sm text-muted">
					Gmail sends a verification link when you add a forwarding address. It arrives in your
					inbox like any other message.
				</p>
			{:else}
				<p class={[NOTICE_CLASS, 'mt-3']}>
					Set <code>INBOUND_EMAIL_DOMAIN</code> to the domain that receives mail to show your address.
				</p>
			{/if}

			{#if data.inbound.problems.length > 0}
				<h4 class="mt-5 section-label">Not delivered</h4>
				<ul class="mt-1 divide-y divide-border" data-testid="inbound-problems">
					{#each data.inbound.problems as problem (problem.id)}
						<li class="flex items-center gap-2 py-2 text-base">
							<div class="min-w-0 flex-1">
								<p class="truncate text-text">{problem.subject || '(no subject)'}</p>
								<p class="truncate text-sm text-muted">
									{problem.sender ?? 'Unknown sender'} · {relativeTime(problem.receivedAt)} ·
									{problem.status === 'blocked'
										? 'Blocked: you unsubscribed from this sender'
										: (problem.error ?? 'Failed')}
								</p>
							</div>
							{#if problem.status === 'blocked'}
								<button
									type="button"
									class={OUTLINE_BUTTON_CLASS}
									onclick={() => void unblock(problem.id)}
								>
									Unblock
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	<section class="mt-6 rounded-lg border border-border bg-bg p-4">
		<h3 class="section-label">This device</h3>
		<div class="mt-2 flex flex-wrap items-center gap-2">
			<a href={resolve('/(app)/bookmarklet')} class={OUTLINE_BUTTON_CLASS}> Bookmarklet </a>
			<button type="button" class={GHOST_BUTTON_CLASS} onclick={() => void signOut()}>
				Sign out
			</button>
		</div>
	</section>
</div>

<Dialog.Root bind:open={regenerateOpen}>
	<Dialog.Portal>
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-40']} />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-[20%] left-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 p-5 focus:outline-none'
			]}
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Regenerate address</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				The current address stops working immediately. Update every newsletter sign-up and Gmail
				forwarding rule that uses it.
			</Dialog.Description>
			{#if regenerateError}
				<p class={[ALERT_CLASS, 'mt-3']} role="alert">{regenerateError}</p>
			{/if}
			<div class="mt-4 flex justify-end gap-2">
				<Dialog.Close class={GHOST_BUTTON_CLASS}>Cancel</Dialog.Close>
				<button
					type="button"
					disabled={regenerating}
					class={OUTLINE_BUTTON_CLASS}
					onclick={() => void regenerate()}
				>
					{regenerating ? 'Working…' : 'Regenerate'}
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
