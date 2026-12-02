<script lang="ts">
	import { onMount } from 'svelte';
	import { Dialog } from 'bits-ui';
	import { invalidateAll } from '$app/navigation';
	import { registerShortcut } from '#lib/keyboard.ts';

	type Choice = { url: string; title: string | null };
	type Report = {
		imported: string[];
		duplicates: string[];
		failures: Array<{ url: string; message: string }>;
	};

	type Props = { open?: boolean };

	let { open = $bindable(false) }: Props = $props();

	let url = $state('');
	let error = $state<string | null>(null);
	let duplicate = $state<string | null>(null);
	let pending = $state(false);
	let choices = $state<Choice[]>([]);
	let selectedChoice = $state<string | null>(null);
	let report = $state<Report | null>(null);
	let importing = $state(false);
	let fileInput: HTMLInputElement | null = $state(null);
	let importSequence = 0;

	function reset() {
		importSequence += 1;
		url = '';
		error = null;
		duplicate = null;
		pending = false;
		choices = [];
		selectedChoice = null;
		report = null;
		importing = false;
	}

	async function readError(response: Response): Promise<string> {
		try {
			const body = (await response.json()) as { message?: string };
			return body.message || 'Could not add that feed.';
		} catch {
			return 'Could not add that feed.';
		}
	}

	async function subscribe(payload: Record<string, string>) {
		error = null;
		duplicate = null;
		report = null;
		pending = true;

		try {
			const response = await fetch('/api/feeds', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});

			if (!response.ok) {
				error = await readError(response);
				pending = false;
				return;
			}

			const result = (await response.json()) as
				| { status: 'subscribed'; feed: { title: string }; imported: number }
				| { status: 'duplicate'; title: string }
				| { status: 'choices'; choices: Choice[] };

			if (result.status === 'duplicate') {
				duplicate = `You're already subscribed to ${result.title}.`;
				pending = false;
				return;
			}

			if (result.status === 'choices') {
				choices = result.choices;
				selectedChoice = result.choices[0]?.url ?? null;
				pending = false;
				return;
			}

			open = false;
			reset();
			await invalidateAll();
		} catch {
			error = 'Could not add that feed.';
			pending = false;
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (choices.length > 0 && selectedChoice) {
			void subscribe({ feedUrl: selectedChoice });
			return;
		}
		void subscribe({ url });
	}

	function chooseAgain() {
		choices = [];
		selectedChoice = null;
	}

	async function importOpml(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		error = null;
		duplicate = null;
		report = null;
		importing = true;
		pending = true;
		const mine = ++importSequence;

		try {
			const form = new FormData();
			form.set('file', file);
			const response = await fetch('/api/feeds/opml', { method: 'POST', body: form });
			if (!response.ok) {
				error = await readError(response);
				return;
			}

			const { jobId } = (await response.json()) as { jobId: string };
			for (;;) {
				const poll = await fetch(`/api/feeds/opml?jobId=${encodeURIComponent(jobId)}`);
				if (mine !== importSequence) return;
				if (!poll.ok) {
					error = await readError(poll);
					return;
				}

				const state = (await poll.json()) as {
					status: 'queued' | 'running' | 'done' | 'failed';
					report?: Report;
					message?: string;
				};
				if (state.status === 'failed') {
					error = state.message || 'Could not import that OPML file.';
					return;
				}
				if (state.status === 'done' && state.report) {
					report = state.report;
					await invalidateAll();
					return;
				}

				await new Promise((resolve) => setTimeout(resolve, 400));
			}
		} catch {
			if (mine === importSequence) error = 'Could not import that OPML file.';
		} finally {
			importing = false;
			pending = false;
			input.value = '';
		}
	}

	onMount(() => registerShortcut('shift+a', () => (open = true)));
</script>

<Dialog.Root bind:open onOpenChange={(next) => !next && reset()}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-overlay" />
		<Dialog.Content
			class="fixed top-[18%] left-1/2 z-50 w-[min(460px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-border bg-bg p-5 text-text shadow-xl focus:outline-none"
		>
			<Dialog.Title class="text-[15px] font-semibold tracking-tight">Add feed</Dialog.Title>
			<Dialog.Description class="mt-1 text-[12px] leading-relaxed text-muted">
				Paste a feed or site URL. The latest ten posts land in your inbox and new ones arrive on
				their own.
			</Dialog.Description>

			<form class="mt-4" onsubmit={submit}>
				{#if choices.length === 0}
					<label for="feed-url" class="mb-1 block text-[11px] font-medium text-muted">
						Feed or site URL
					</label>
					<input
						id="feed-url"
						name="url"
						type="text"
						inputmode="url"
						autocomplete="off"
						spellcheck="false"
						placeholder="https://example.com"
						bind:value={url}
						class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none"
					/>
				{:else}
					<p class="mb-1.5 text-[11px] font-medium text-muted">This site has several feeds</p>
					<div class="space-y-1">
						{#each choices as choice (choice.url)}
							<label
								class="flex cursor-pointer items-start gap-2 rounded-md border border-border px-2.5 py-2 text-[12px] hover:bg-hover"
							>
								<input
									type="radio"
									name="feed-choice"
									value={choice.url}
									checked={selectedChoice === choice.url}
									onchange={() => (selectedChoice = choice.url)}
									class="mt-0.5 accent-[var(--accent)]"
								/>
								<span class="min-w-0">
									<span class="block truncate font-medium text-text">
										{choice.title || choice.url}
									</span>
									<span class="block truncate text-[11px] text-muted">{choice.url}</span>
								</span>
							</label>
						{/each}
					</div>
					<button
						type="button"
						class="mt-2 text-[11px] text-muted hover:text-text hover:underline"
						onclick={chooseAgain}
					>
						Use a different URL
					</button>
				{/if}

				{#if duplicate}
					<p
						class="mt-3 rounded-md border border-border bg-hover px-3 py-2 text-[12px] text-body"
						role="status"
					>
						{duplicate}
					</p>
				{/if}

				{#if error}
					<p
						class="mt-3 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] text-accent"
						role="alert"
					>
						{error}
					</p>
				{/if}

				{#if report}
					<div
						class="mt-3 rounded-md border border-border bg-hover px-3 py-2 text-[12px] text-body"
						data-testid="opml-report"
					>
						<p>
							Imported {report.imported.length}
							{report.imported.length === 1 ? 'feed' : 'feeds'} · skipped {report.duplicates.length}
							duplicate{report.duplicates.length === 1 ? '' : 's'} · failed {report.failures.length}
						</p>
						{#if report.failures.length > 0}
							<ul class="mt-1.5 space-y-0.5 text-[11px] text-muted">
								{#each report.failures as failure (failure.url)}
									<li class="truncate" title={failure.message}>
										{failure.message} <span class="text-faint">{failure.url}</span>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}

				<div class="mt-4 flex items-center gap-2">
					<button
						type="button"
						class="text-[12px] text-accent hover:underline focus:outline-none disabled:opacity-50"
						disabled={pending}
						onclick={() => fileInput?.click()}
					>
						{importing ? 'Importing…' : 'Import OPML…'}
					</button>
					<span class="flex-1"></span>
					<Dialog.Close
						class="h-8 rounded-md px-3 text-[12px] font-medium text-muted hover:bg-hover hover:text-text focus:outline-none"
					>
						Cancel
					</Dialog.Close>
					<button
						type="submit"
						disabled={pending || (choices.length === 0 && url.trim().length === 0)}
						class="h-8 rounded-md border border-border bg-bg px-3 text-[12px] font-medium text-text hover:border-muted focus:outline-none disabled:opacity-50"
					>
						{pending ? 'Adding…' : 'Add feed'}
					</button>
				</div>

				<input
					bind:this={fileInput}
					type="file"
					accept=".opml,.xml,text/xml,application/xml"
					class="hidden"
					data-testid="opml-input"
					onchange={importOpml}
				/>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
