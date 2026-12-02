<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';

	type Props = {
		signUpOpen: boolean;
		/** Validated same-origin path to open after signing in. */
		redirectTo?: string;
	};

	let { signUpOpen, redirectTo = '/' }: Props = $props();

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

		const result = signUpOpen
			? await authClient.signUp.email({
					name: typeof name === 'string' ? name : '',
					email,
					password
				})
			: await authClient.signIn.email({ email, password });

		pending = false;

		if (result.error) {
			if (signUpOpen) {
				errorMessage = result.error.message || 'Could not create your account.';
			} else {
				errorMessage =
					result.error.status === 401
						? 'Wrong email or password.'
						: result.error.message || 'Could not sign in.';
			}
			return;
		}

		const current = `${page.url.pathname}${page.url.search}`;
		if (redirectTo === current) {
			// The popup is already on the page that has to finish the save; rerun its load with the
			// session cookie that just arrived instead of navigating to the same URL.
			await invalidateAll();
			return;
		}

		// eslint-disable-next-line svelte/no-navigation-without-resolve -- redirectTo is validated as a same-origin app path
		await goto(redirectTo);
	}
</script>

{#if errorMessage}
	<p
		class="mt-5 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-[12px] text-accent"
		role="alert"
	>
		{errorMessage}
	</p>
{/if}

<form class="mt-6 space-y-3" onsubmit={submit}>
	{#if signUpOpen}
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
			autocomplete={signUpOpen ? 'new-password' : 'current-password'}
			minlength={signUpOpen ? 8 : undefined}
			required
		/>
	</label>

	<button
		type="submit"
		disabled={pending}
		class="mt-2 h-9 w-full rounded-md bg-accent text-[13px] font-medium text-bg transition-opacity hover:opacity-90 focus:outline-none disabled:opacity-60"
	>
		{pending ? 'Please wait…' : signUpOpen ? 'Create account' : 'Sign in'}
	</button>
</form>
