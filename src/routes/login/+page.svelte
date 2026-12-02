<script lang="ts">
	import LoginForm from '#lib/components/LoginForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.signUpOpen ? 'Create account' : 'Sign in'} · reader</title>
</svelte:head>

<main class="grid min-h-dvh place-items-center bg-bg px-6 text-text">
	<div class="w-full max-w-[340px] pb-16">
		<div class="mb-9 flex items-center gap-2">
			<span class="text-[17px] leading-none text-accent" aria-hidden="true">◐</span>
			<span class="text-[14px] font-semibold tracking-tight">reader</span>
		</div>

		<h1 class="text-[19px] font-semibold tracking-tight">
			{data.signUpOpen ? 'Create your account' : 'Welcome back'}
		</h1>
		<p class="mt-1.5 max-w-[300px] text-[12px] leading-relaxed text-muted">
			{data.signUpOpen
				? 'This is a fresh install. Your account becomes the owner, and sign-up closes afterwards.'
				: 'Sign in to your reading list.'}
		</p>

		<LoginForm signUpOpen={data.signUpOpen} redirectTo={data.redirectTo} />
	</div>
</main>
