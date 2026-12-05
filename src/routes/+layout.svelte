<script lang="ts">
	import './layout.css';
	import './motion.css';
	import { onMount } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { Tooltip } from 'bits-ui';
	import { Toaster } from 'svelte-sonner';
	import favicon from '#lib/assets/favicon.svg';
	import Icon from '#lib/components/Icon.svelte';
	import {
		finishReaderRestore,
		motion,
		prepareReaderRestore,
		reducedMotion
	} from '#lib/motion.svelte.ts';
	import { watchSystemTheme } from '#lib/theme.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const toastOptions = {
		unstyled: true,
		classes: {
			toast:
				'flex min-h-10 items-center gap-3 rounded-lg border border-border bg-raised py-2 pr-2 pl-3.5 text-text shadow-lg',
			title: 'text-base text-text',
			content: 'flex-1',
			icon: 'shrink-0 [&_svg]:size-4',
			actionButton:
				"ml-1 flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-base font-medium text-text hover:bg-hover focus:outline-none after:inline-grid after:h-[18px] after:min-w-[18px] after:place-items-center after:rounded-sm after:border after:border-border after:bg-kbd after:font-mono after:text-sm after:text-muted after:content-['Z']",
			success: '[&_[data-icon]]:text-success',
			info: '[&_[data-icon]]:text-muted',
			warning: '[&_[data-icon]]:text-warning',
			error: '[&_[data-icon]]:text-danger'
		}
	};

	const READER_ROUTE = '/(reader)/item/[id]';
	/** The list pages whose rows share their title and icon with the reader. */
	const LIST_ROUTES = new Set([
		'/(app)',
		'/(app)/[view]',
		'/(app)/library',
		'/(app)/search',
		'/(app)/feeds/[id]'
	]);

	let transitionToken = 0;

	/**
	 * Wraps list/reader navigations in a view transition. The row or reader sets `motion.sharedId`
	 * before navigating so the title and icon morph; phones also slide (push/pop) via `data-vt`.
	 * SvelteKit waits for the promise below, and the transition's callback resolves it just before
	 * swapping the page, so the old snapshot is the outgoing page.
	 */
	onNavigate((navigation) => {
		if (!navigation.from || !navigation.to) return;

		const fromReader = navigation.from.route.id === READER_ROUTE;
		const toReader = navigation.to.route.id === READER_ROUTE;
		const fromList = LIST_ROUTES.has(navigation.from.route.id ?? '');
		const toList = LIST_ROUTES.has(navigation.to.route.id ?? '');
		const listReader = (fromList && toReader) || (fromReader && toList) || (fromReader && toReader);

		// Filters and `?sel=` changes keep the pathname; those are not page changes. Anything
		// outside a list/reader pair is not a shared-element open, so drop the stale name too.
		if (!listReader || navigation.from.url.pathname === navigation.to.url.pathname) {
			motion.sharedId = null;
			return;
		}

		if (typeof document === 'undefined' || !document.startViewTransition || reducedMotion()) {
			motion.sharedId = null;
			return;
		}

		// Reader-to-reader is a plain cross-fade; the title must not morph between articles.
		if (fromReader && toReader) motion.sharedId = null;

		const root = document.documentElement;
		const phone = matchMedia('(max-width: 767px)').matches;
		const direction =
			phone && fromList && toReader ? 'push' : phone && fromReader && toList ? 'pop' : null;

		delete root.dataset.vt;
		if (direction) root.dataset.vt = direction;

		// A newer navigation skips the in-flight transition, whose `finished` then rejects.
		const token = ++transitionToken;
		const restored = toReader ? prepareReaderRestore() : null;
		let snapshotReader: HTMLElement | null = null;
		let snapshotArticle: HTMLElement | null = null;
		let snapshotTop = 0;

		function restoreSnapshotDom() {
			if (snapshotReader) snapshotReader.scrollTop = snapshotTop;
			snapshotArticle?.style.removeProperty('transform');
			snapshotReader = null;
			snapshotArticle = null;
		}

		return new Promise<void>((resolve) => {
			let transition: ViewTransition;
			try {
				transition = document.startViewTransition(async () => {
					resolve();
					await navigation.complete.catch(() => finishReaderRestore());
					// The incoming snapshot must contain the saved reading position, not the temporary
					// scroll-to-top the reader uses while its new layout settles.
					await restored;
					// A nested scroller cannot be moved while the incoming snapshot is captured: the
					// browser resets it to zero. Offset the article for the snapshot instead, then put
					// the real scroll position back once the transition has finished.
					if (toReader && motion.readerScrollTop) {
						snapshotReader = document.querySelector<HTMLElement>('[data-testid="reader-scroll"]');
						snapshotArticle = snapshotReader?.querySelector<HTMLElement>('.reader-prose') ?? null;
						snapshotTop = motion.readerScrollTop;
						snapshotArticle?.style.setProperty(
							'transform',
							`translateY(${-motion.readerScrollTop}px)`
						);
					}
				});
			} catch {
				delete root.dataset.vt;
				motion.sharedId = null;
				finishReaderRestore();
				restoreSnapshotDom();
				resolve();
				return;
			}

			void transition.finished
				.catch(() => {})
				.finally(() => {
					// `ready` can precede an async scroll restore. Only remove the snapshot offset once
					// the incoming snapshot is no longer visible.
					restoreSnapshotDom();
					if (token !== transitionToken) return;
					delete root.dataset.vt;
					motion.sharedId = null;
					motion.readerScrollTop = null;
				});
		});
	});

	onMount(() => {
		// Lets the end-to-end suite wait for hydration before sending shortcuts.
		document.documentElement.dataset.hydrated = 'true';
		return watchSystemTheme();
	});
</script>

{#snippet toastSuccessIcon()}
	<Icon name="check" size={14} class="text-success" />
{/snippet}

<svelte:head>
	<link rel="icon" type="image/svg+xml" href={favicon} />
</svelte:head>

<Tooltip.Provider delayDuration={250}>
	{@render children()}
</Tooltip.Provider>

<Toaster
	position="bottom-right"
	offset={16}
	mobileOffset={{ bottom: 72 }}
	successIcon={toastSuccessIcon}
	{toastOptions}
/>
