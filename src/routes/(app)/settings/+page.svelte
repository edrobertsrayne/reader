<script lang="ts">
	import { GHOST_BUTTON_CLASS, INPUT_CLASS, OUTLINE_BUTTON_CLASS } from '#lib/ui.ts';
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
</div>
