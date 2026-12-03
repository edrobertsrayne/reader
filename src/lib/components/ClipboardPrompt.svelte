<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { Dialog } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import {
		ALERT_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		OUTLINE_BUTTON_CLASS
	} from '#lib/ui.ts';
	import { clipboardUrl, hasBeenAsked, markAsked } from '#lib/clipboard-prompt.ts';
	import { saveUrl } from '#lib/save-client.ts';

	let open = $state(false);
	let url = $state('');
	let error = $state<string | null>(null);
	let pending = $state(false);
	let addButton = $state<HTMLButtonElement | null>(null);

	// Plain flag: only one check runs at a time, so mount and focus firing together stay silent.
	let checking = false;

	function anotherDialogOpen(): boolean {
		return document.querySelector('[role="dialog"][data-state="open"]') !== null;
	}

	function close() {
		open = false;
		error = null;
		pending = false;
	}

	/**
	 * Reads the clipboard and offers it, quietly. Every step that fails — no clipboard API, a
	 * blocked read, another dialog, an unsaved lookup that does not answer — ends the check with
	 * nothing visible and nothing logged. Only a URL that is neither asked about nor saved opens
	 * the dialog.
	 */
	async function check() {
		if (checking || open) return;
		if (anotherDialogOpen()) return;

		checking = true;
		try {
			let text: string;
			try {
				// Some browsers throw on the property itself when clipboard access is blocked.
				if (typeof navigator.clipboard?.readText !== 'function') return;
				text = await navigator.clipboard.readText();
			} catch {
				return;
			}

			const candidate = clipboardUrl(text, window.location.origin);
			if (!candidate) return;
			if (hasBeenAsked(candidate)) return;

			let saved: boolean;
			try {
				const response = await fetch(`/api/items/lookup?url=${encodeURIComponent(candidate)}`);
				if (!response.ok) return;

				const body = (await response.json()) as { saved?: unknown };
				saved = body.saved === true;
			} catch {
				return;
			}

			if (saved) {
				// Remember it so later focus events skip the network.
				markAsked(candidate);
				return;
			}

			// The reader may have opened another dialog while the lookup was in flight.
			if (anotherDialogOpen()) return;

			markAsked(candidate);
			url = text.trim();
			error = null;
			open = true;
		} finally {
			checking = false;
		}
	}

	async function confirm() {
		if (pending) return;

		error = null;
		pending = true;

		const result = await saveUrl(url);
		if (!result.ok) {
			error = result.message;
			pending = false;
			return;
		}

		close();
		await invalidateAll();
		toast('Saved to inbox');
	}

	onMount(() => {
		const onFocus = () => void check();
		window.addEventListener('focus', onFocus);
		void check();

		return () => window.removeEventListener('focus', onFocus);
	});
</script>

<Dialog.Root bind:open onOpenChange={(next) => !next && close()}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class="fixed top-[18%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
			onOpenAutoFocus={(event: Event) => {
				event.preventDefault();
				addButton?.focus();
			}}
		>
			<Dialog.Title class={DIALOG_TITLE_CLASS}>Add to inbox?</Dialog.Title>
			<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				You have a link copied. Save it to your inbox?
			</Dialog.Description>

			<p class="mt-3 truncate text-sm text-faint" title={url}>{url}</p>

			{#if error}
				<p class={[ALERT_CLASS, 'mt-3']} role="alert">
					{error}
				</p>
			{/if}

			<div class="mt-4 flex justify-end gap-2">
				<Dialog.Close class={GHOST_BUTTON_CLASS}>Dismiss</Dialog.Close>
				<button
					bind:this={addButton}
					type="button"
					disabled={pending}
					class={OUTLINE_BUTTON_CLASS}
					onclick={confirm}
				>
					{pending ? 'Saving…' : 'Add to inbox'}
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
