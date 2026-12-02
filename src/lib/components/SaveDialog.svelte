<script lang="ts">
	import { Dialog } from 'bits-ui';
	import {
		ALERT_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		INPUT_CLASS,
		OUTLINE_BUTTON_CLASS
	} from '#lib/ui.ts';
	import { invalidateAll } from '$app/navigation';
	import { deserialize } from '$app/forms';

	type Props = {
		open?: boolean;
		onSaved?: () => void;
	};

	let { open = $bindable(false), onSaved }: Props = $props();

	let url = $state('');
	let error = $state<string | null>(null);
	let pending = $state(false);

	function reset() {
		url = '';
		error = null;
		pending = false;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		error = null;
		pending = true;

		try {
			const body = new FormData();
			body.set('url', url);
			const response = await fetch('/?/save', { method: 'POST', body });
			const result = deserialize<Record<string, unknown>, { message?: string }>(
				await response.text()
			);

			if (result.type === 'failure') {
				error = result.data?.message || 'Could not save that URL.';
				pending = false;
				return;
			}
			if (result.type !== 'success') {
				error = 'Could not save that URL.';
				pending = false;
				return;
			}

			open = false;
			reset();
			await invalidateAll();
			onSaved?.();
		} catch {
			error = 'Could not save that URL.';
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open onOpenChange={(next) => !next && reset()}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class="fixed top-[18%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Save article</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				Paste a URL. It lands in your inbox immediately and is extracted in the background.
			</Dialog.Description>

			<form class="mt-4" onsubmit={submit}>
				<label for="save-url" class="mb-1 block text-sm font-medium text-muted">URL</label>
				<input
					id="save-url"
					name="url"
					type="text"
					inputmode="url"
					autocomplete="off"
					spellcheck="false"
					placeholder="https://example.com/article"
					bind:value={url}
					class={INPUT_CLASS}
				/>

				{#if error}
					<p class={[ALERT_CLASS, 'mt-3']} role="alert">
						{error}
					</p>
				{/if}

				<div class="mt-4 flex justify-end gap-2">
					<Dialog.Close class={GHOST_BUTTON_CLASS}>Cancel</Dialog.Close>
					<button
						type="submit"
						disabled={pending || url.trim().length === 0}
						class={OUTLINE_BUTTON_CLASS}
					>
						{pending ? 'Saving…' : 'Save article'}
					</button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
