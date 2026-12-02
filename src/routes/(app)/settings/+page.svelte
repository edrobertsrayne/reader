<script lang="ts">
	import { untrack } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let timezone = $state(untrack(() => data.settings.timezone));
	let status = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let message = $state('');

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
</script>

<svelte:head>
	<title>Settings · reader</title>
</svelte:head>

<div class="mx-auto max-w-[560px] px-5 py-8">
	<h2 class="text-[15px] font-semibold text-text">Settings</h2>
	<p class="mt-1 text-[12px] text-muted">
		Snooze presets are calculated in this timezone, including across daylight-saving changes.
	</p>

	<form
		class="mt-6 rounded-xl border border-border bg-bg p-4"
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
	>
		<label class="block text-[12px] font-medium text-text" for="timezone">Timezone</label>
		<input
			id="timezone"
			name="timezone"
			bind:value={timezone}
			list="timezone-options"
			autocomplete="off"
			spellcheck="false"
			class="mt-1.5 h-9 w-full rounded-md border border-border bg-bg px-2.5 font-mono text-[12px] text-text focus:border-accent focus:ring-0 focus:outline-none"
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
			<button
				type="submit"
				disabled={status === 'saving'}
				class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-60"
			>
				Save
			</button>
			<button
				type="button"
				class="h-8 rounded-md px-2.5 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none"
				onclick={useBrowserTimezone}
			>
				Use this browser's timezone
			</button>
			{#if message}
				<span
					class="ml-auto text-[12px]"
					class:text-accent={status === 'saved'}
					class:text-muted={status !== 'saved'}
					role="status"
				>
					{message}
				</span>
			{/if}
		</div>
	</form>
</div>
