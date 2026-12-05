<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { Dialog } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import {
		ALERT_CLASS,
		DIALOG_CLASS,
		DIALOG_DESCRIPTION_CLASS,
		DIALOG_TITLE_CLASS,
		GHOST_BUTTON_CLASS,
		OUTLINE_BUTTON_CLASS,
		OVERLAY_CLASS
	} from '#lib/ui.ts';
	import { clipboardUrl, hasBeenAsked, markAsked } from '#lib/clipboard-prompt.ts';
	import { hostname } from '#lib/format.ts';
	import { saveUrl } from '#lib/save-client.ts';

	type FeedOffer = { url: string; title: string | null };
	type Mode = 'page' | 'both' | 'feed';

	let open = $state(false);
	let url = $state('');
	let error = $state<string | null>(null);
	let pending = $state<'page' | 'feed' | null>(null);
	let mode = $state<Mode>('page');
	let feed = $state<FeedOffer | null>(null);
	let pageButton = $state<HTMLButtonElement | null>(null);
	let feedButton = $state<HTMLButtonElement | null>(null);

	// Plain flag: only one check runs at a time, so mount and focus firing together stay silent.
	let checking = false;

	function anotherDialogOpen(): boolean {
		return document.querySelector('[role="dialog"][data-state="open"]') !== null;
	}

	function close() {
		open = false;
		error = null;
		pending = null;
		mode = 'page';
		feed = null;
	}

	/** Accepts only the shape the lookup promises; anything else means "no feed to offer". */
	function parseFeed(value: unknown): FeedOffer | null {
		if (!value || typeof value !== 'object') return null;
		const candidate = value as { url?: unknown; title?: unknown };
		if (typeof candidate.url !== 'string' || !candidate.url) return null;
		if (
			candidate.title !== undefined &&
			candidate.title !== null &&
			typeof candidate.title !== 'string'
		) {
			return null;
		}
		return {
			url: candidate.url,
			title: typeof candidate.title === 'string' ? candidate.title : null
		};
	}

	function feedLabel(offer: FeedOffer): string {
		return offer.title?.trim() || hostname(offer.url);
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
			let offer: FeedOffer | null = null;
			let isFeed = false;
			try {
				const response = await fetch(`/api/items/lookup?url=${encodeURIComponent(candidate)}`);
				if (!response.ok) return;

				const body = (await response.json()) as {
					saved?: unknown;
					feed?: unknown;
					isFeed?: unknown;
				};
				saved = body.saved === true;
				offer = parseFeed(body.feed);
				// An old server answers without this field; it then means "not a feed".
				isFeed = body.isFeed === true;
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

			// A feed URL that is already subscribed offers nothing; saving it as a page would fail.
			if (isFeed && !offer) return;

			url = text.trim();
			error = null;
			feed = offer;
			mode = isFeed ? 'feed' : offer ? 'both' : 'page';
			open = true;
		} finally {
			checking = false;
		}
	}

	async function confirm() {
		if (pending !== null) return;

		error = null;
		pending = 'page';

		const result = await saveUrl(url);
		if (!result.ok) {
			error = result.message;
			pending = null;
			return;
		}

		close();
		await invalidateAll();
		toast('Saved to inbox');
	}

	async function subscribeError(response: Response): Promise<string> {
		try {
			const body = (await response.json()) as { message?: unknown };
			if (typeof body.message === 'string' && body.message.trim()) return body.message;
		} catch {
			// Fall through to the generic message.
		}
		return 'Could not add that feed.';
	}

	async function addFeed() {
		if (pending !== null) return;
		const offer = feed;
		if (!offer) return;

		error = null;
		pending = 'feed';

		let response: Response;
		try {
			response = await fetch('/api/feeds', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ feedUrl: offer.url })
			});
		} catch {
			error = 'Could not add that feed.';
			pending = null;
			return;
		}

		if (!response.ok) {
			error = await subscribeError(response);
			pending = null;
			return;
		}

		let result: { status?: unknown; feed?: { title?: unknown }; title?: unknown };
		try {
			result = (await response.json()) as typeof result;
		} catch {
			error = 'Could not add that feed.';
			pending = null;
			return;
		}

		const label = feedLabel(offer);

		if (result.status === 'subscribed') {
			close();
			await invalidateAll();
			const title = typeof result.feed?.title === 'string' ? result.feed.title : label;
			toast(`Subscribed to ${title}`);
			return;
		}

		if (result.status === 'duplicate') {
			close();
			const title = typeof result.title === 'string' ? result.title : label;
			toast(`Already subscribed to ${title}`);
			return;
		}

		error = 'Could not add that feed.';
		pending = null;
	}

	function focusAction() {
		if (mode === 'feed') feedButton?.focus();
		else pageButton?.focus();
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
		<Dialog.Overlay class={[OVERLAY_CLASS, 'z-40']} />
		<Dialog.Content
			class={[
				DIALOG_CLASS,
				'fixed top-[18%] left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 p-5 focus:outline-none'
			]}
			onOpenAutoFocus={(event: Event) => {
				event.preventDefault();
				focusAction();
			}}
		>
			{#if mode === 'feed'}
				<Dialog.Title class={DIALOG_TITLE_CLASS}>Add feed?</Dialog.Title>
				<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
					You have a feed link copied. Subscribe to it?
				</Dialog.Description>
			{:else if mode === 'both'}
				<Dialog.Title class={DIALOG_TITLE_CLASS}>Save page or add feed?</Dialog.Title>
				<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
					You have a link copied, and its site has a feed. Save this page to your inbox, or
					subscribe to the feed?
				</Dialog.Description>
			{:else}
				<Dialog.Title class={DIALOG_TITLE_CLASS}>Add to inbox?</Dialog.Title>
				<Dialog.Description class={DIALOG_DESCRIPTION_CLASS}>
					You have a link copied. Save it to your inbox?
				</Dialog.Description>
			{/if}

			<p class="mt-3 truncate text-sm text-faint" title={url}>{url}</p>
			{#if mode === 'both' && feed}
				<p class="mt-1 truncate text-sm text-faint" title={feed.url}>Feed: {feedLabel(feed)}</p>
			{/if}

			{#if error}
				<p class={[ALERT_CLASS, 'mt-3']} role="alert">
					{error}
				</p>
			{/if}

			<div class="mt-4 flex justify-end gap-2">
				<Dialog.Close class={GHOST_BUTTON_CLASS}>Dismiss</Dialog.Close>
				{#if mode !== 'page'}
					<button
						bind:this={feedButton}
						type="button"
						disabled={pending !== null}
						class={OUTLINE_BUTTON_CLASS}
						onclick={addFeed}
					>
						{pending === 'feed' ? 'Adding…' : 'Add feed'}
					</button>
				{/if}
				{#if mode !== 'feed'}
					<button
						bind:this={pageButton}
						type="button"
						disabled={pending !== null}
						class={OUTLINE_BUTTON_CLASS}
						onclick={confirm}
					>
						{pending === 'page' ? 'Saving…' : 'Add to inbox'}
					</button>
				{/if}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
