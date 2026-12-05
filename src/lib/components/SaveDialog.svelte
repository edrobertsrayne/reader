<script lang="ts">
	import { Dialog } from 'bits-ui';
	import {
		ALERT_CLASS,
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		INPUT_CLASS,
		OUTLINE_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import { invalidateAll } from '$app/navigation';
	import { saveUrl } from '#lib/save-client.ts';

	type Props = {
		open?: boolean;
		onSaved?: () => void;
	};

	let { open = $bindable(false), onSaved }: Props = $props();

	let url = $state('');
	let error = $state<string | null>(null);
	let pending = $state(false);
	let formEl: HTMLFormElement | undefined;

	function reset() {
		url = '';
		error = null;
		pending = false;
	}

	/**
	 * Bare Enter inside the dialog submits, the same as clicking "Save article". Buttons keep their
	 * native meaning, and IME composition and modifier chords are left alone.
	 */
	function onContentKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.isComposing) return;
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

		const target = event.target;
		if (!(target instanceof Element) || target.closest('button, [role="button"]')) return;

		// Cancelling the browser's implicit submission keeps the input on one submit path, so a
		// single Enter can never save twice.
		event.preventDefault();
		formEl?.requestSubmit();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending || url.trim().length === 0) return;
		error = null;
		pending = true;

		const result = await saveUrl(url);
		if (!result.ok) {
			error = result.message;
			pending = false;
			return;
		}

		open = false;
		reset();
		await invalidateAll();
		onSaved?.();
	}
</script>

<Dialog.Root bind:open onOpenChange={(next) => !next && reset()}>
	<Dialog.Portal>
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-40']} />
		<Dialog.Content
			tabindex={-1}
			onkeydown={onContentKeydown}
			class={[
				DIALOG_CLASS,
				'fixed top-[18%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 p-5 focus:outline-none'
			]}
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Save article</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				Paste a URL. It lands in your inbox immediately and is extracted in the background.
			</Dialog.Description>

			<form class="mt-4" onsubmit={submit} bind:this={formEl}>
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
					<Dialog.Close type="button" class={GHOST_BUTTON_CLASS}>Cancel</Dialog.Close>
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
