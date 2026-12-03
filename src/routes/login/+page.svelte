<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	import { APP_NAME } from '#lib/app-name.ts';
	import LoginForm from '#lib/components/LoginForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.signUpOpen ? 'Create account' : 'Sign in'} · {APP_NAME}</title>
</svelte:head>

<main class="grid min-h-dvh place-items-center bg-bg px-6 text-text">
	<div class="w-full max-w-[340px] pb-16">
		<div class="mb-9 flex items-center gap-2">
			<Logo />
			<span class="text-base font-semibold tracking-tight">{APP_NAME}</span>
		</div>

		<h1 class="text-lg font-semibold tracking-tight">
			{data.signUpOpen ? 'Create your account' : 'Welcome back'}
		</h1>
		<p class="mt-1.5 max-w-[300px] text-base leading-relaxed text-muted">
			{data.signUpOpen
				? 'This is a fresh install. Your account becomes the owner, and sign-up closes afterwards.'
				: 'Sign in to your reading list.'}
		</p>

		<LoginForm signUpOpen={data.signUpOpen} redirectTo={data.redirectTo} />
	</div>
</main>
