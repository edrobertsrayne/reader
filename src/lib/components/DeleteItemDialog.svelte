<script lang="ts">
	import { AlertDialog } from 'bits-ui';
	import {
		ALERT_CLASS,
		DANGER_BUTTON_CLASS,
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';

	type Props = {
		open?: boolean;
		/** The item's title, or its hostname when the title is empty. */
		title: string;
		/** Resolves true when the dialog may close, false when the delete failed. */
		onconfirm: () => Promise<boolean>;
	};

	let { open = $bindable(false), title, onconfirm }: Props = $props();

	let pending = $state(false);
	let error = $state<string | null>(null);
	let cancelButton = $state<HTMLButtonElement | null>(null);

	function reset() {
		pending = false;
		error = null;
	}

	async function confirm() {
		if (pending) return;

		pending = true;
		error = null;
		try {
			if (await onconfirm()) {
				open = false;
				return;
			}
			error = 'Couldn’t delete this item. Try again.';
		} finally {
			pending = false;
		}
	}
</script>

<AlertDialog.Root bind:open onOpenChange={(next) => !next && reset()}>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class={[OVERLAY_CLASS, 'z-40']} data-testid="delete-overlay" />
		<AlertDialog.Content
			class={`${DIALOG_CLASS} fixed top-[18%] left-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 p-5 focus:outline-none`}
			interactOutsideBehavior="close"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				cancelButton?.focus();
			}}
		>
			<AlertDialog.Title class={DIALOG_TITLE_CLASS}>Delete this item?</AlertDialog.Title>
			<AlertDialog.Description class={DIALOG_DESCRIPTION_CLASS}>
				“{title}” will be permanently deleted, along with its saved content and reading position.
				This can’t be undone.
			</AlertDialog.Description>

			{#if error}
				<p class={[ALERT_CLASS, 'mt-3']} role="alert">{error}</p>
			{/if}

			<div class="mt-4 flex items-center justify-end gap-2">
				<AlertDialog.Cancel class={GHOST_BUTTON_CLASS} disabled={pending} bind:ref={cancelButton}>
					Cancel
				</AlertDialog.Cancel>
				<AlertDialog.Action
					class={DANGER_BUTTON_CLASS}
					disabled={pending}
					data-testid="delete-confirm"
					onclick={confirm}
				>
					{pending ? 'Deleting…' : 'Delete'}
				</AlertDialog.Action>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
