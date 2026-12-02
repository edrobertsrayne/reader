<script lang="ts">
	import LoginForm from '#lib/components/LoginForm.svelte';
	import { hostname } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const status = $derived(data.state?.status);

	$effect(() => {
		if (status !== 'saved' && status !== 'existing') return;

		// Give the reader a moment to see what happened, then get out of the way.
		const timer = setTimeout(() => window.close(), 1_500);
		return () => clearTimeout(timer);
	});
</script>

<svelte:head>
	<title
		>{status === 'error' ? "Couldn't save" : status === 'existing' ? 'Already saved' : 'Saved'} · reader</title
	>
</svelte:head>

<main class="grid min-h-dvh place-items-center bg-bg px-6 text-text">
	<div class="w-full max-w-[360px] pb-10">
		<div class="mb-7 flex items-center gap-2">
			<span class="text-[15px] leading-none text-accent" aria-hidden="true">◐</span>
			<span class="text-[13px] font-semibold tracking-tight">reader</span>
		</div>

		{#if !data.signedIn}
			<h1 class="text-[17px] font-semibold tracking-tight">Sign in to save</h1>
			<p class="mt-1.5 text-[12px] leading-relaxed text-muted">
				Your session expired. Sign in and this save finishes by itself.
			</p>
			<LoginForm signUpOpen={data.signUpOpen} redirectTo={data.redirectTo} />
		{:else if data.state?.status === 'error'}
			<h1 class="text-[17px] font-semibold tracking-tight">Couldn't save this page</h1>
			<p
				class="mt-3 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] leading-relaxed text-accent"
				role="alert"
				data-save-status="error"
			>
				{data.state.message}
			</p>
			<p class="mt-3 truncate text-[11px] text-faint" title={data.target}>{data.target}</p>
		{:else if data.state}
			<h1 class="text-[17px] font-semibold tracking-tight" data-save-status={data.state.status}>
				{data.state.status === 'existing' ? 'Already saved — moved to top' : 'Saved'}
			</h1>
			<p class="mt-2 text-[12px] leading-relaxed text-muted">
				{data.state.title || hostname(data.target)}
			</p>
		{/if}
	</div>
</main>
