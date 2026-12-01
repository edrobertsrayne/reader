<script lang="ts">
	import { Dialog } from 'bits-ui';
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
			class="fixed top-[18%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
		>
			<Dialog.Title class="text-[15px] font-semibold tracking-tight">Save article</Dialog.Title>
			<Dialog.Description class="mt-1 text-[12px] leading-relaxed text-muted">
				Paste a URL. It lands in your inbox immediately and is extracted in the background.
			</Dialog.Description>

			<form class="mt-4" onsubmit={submit}>
				<label for="save-url" class="mb-1 block text-[11px] font-medium text-muted">URL</label>
				<input
					id="save-url"
					name="url"
					type="text"
					inputmode="url"
					autocomplete="off"
					spellcheck="false"
					placeholder="https://example.com/article"
					bind:value={url}
					class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none"
				/>

				{#if error}
					<p
						class="mt-3 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] text-accent"
						role="alert"
					>
						{error}
					</p>
				{/if}

				<div class="mt-4 flex justify-end gap-2">
					<Dialog.Close
						class="h-8 rounded-md px-3 text-[12px] font-medium text-muted hover:bg-hover hover:text-text focus:outline-none"
					>
						Cancel
					</Dialog.Close>
					<button
						type="submit"
						disabled={pending || url.trim().length === 0}
						class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-50"
					>
						{pending ? 'Saving…' : 'Save article'}
					</button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
