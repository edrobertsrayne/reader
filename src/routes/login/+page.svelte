<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let errorMessage = $state<string | null>(null);
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = null;
		pending = true;

		const form = new FormData(event.currentTarget as HTMLFormElement);
		const email = form.get('email');
		const password = form.get('password');
		if (typeof email !== 'string' || typeof password !== 'string') {
			pending = false;
			return;
		}
		const name = form.get('name');

		const result = data.signUpOpen
			? await authClient.signUp.email({
					name: typeof name === 'string' ? name : '',
					email,
					password
				})
			: await authClient.signIn.email({ email, password });

		pending = false;

		if (result.error) {
			if (data.signUpOpen) {
				errorMessage = result.error.message || 'Could not create your account.';
			} else {
				errorMessage =
					result.error.status === 401
						? 'Wrong email or password.'
						: result.error.message || 'Could not sign in.';
			}
			return;
		}

		await goto(resolve('/(app)'));
	}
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

		{#if errorMessage}
			<p
				class="mt-5 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] text-accent"
				role="alert"
			>
				{errorMessage}
			</p>
		{/if}

		<form class="mt-6 space-y-3" onsubmit={submit}>
			{#if data.signUpOpen}
				<label class="block">
					<span class="mb-1 block text-[11px] font-medium text-muted">Name</span>
					<input
						class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none"
						type="text"
						name="name"
						id="name"
						autocomplete="name"
						required
					/>
				</label>
			{/if}

			<label class="block">
				<span class="mb-1 block text-[11px] font-medium text-muted">Email</span>
				<input
					class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none"
					type="email"
					name="email"
					id="email"
					autocomplete="email"
					required
				/>
			</label>

			<label class="block">
				<span class="mb-1 block text-[11px] font-medium text-muted">Password</span>
				<input
					class="h-9 w-full rounded-md border border-border bg-bg px-3 text-[13px] text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none"
					type="password"
					name="password"
					id="password"
					autocomplete={data.signUpOpen ? 'new-password' : 'current-password'}
					minlength={data.signUpOpen ? 8 : undefined}
					required
				/>
			</label>

			<button
				type="submit"
				disabled={pending}
				class="mt-2 h-9 w-full rounded-md bg-accent text-[13px] font-medium text-bg transition-opacity hover:opacity-90 focus:outline-none disabled:opacity-60"
			>
				{pending ? 'Please wait…' : data.signUpOpen ? 'Create account' : 'Sign in'}
			</button>
		</form>
	</div>
</main>
