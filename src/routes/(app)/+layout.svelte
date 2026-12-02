<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Tooltip } from 'bits-ui';
	import Icon from '#lib/components/Icon.svelte';
	import { authClient } from '#lib/auth-client.ts';
	import { registerShortcut } from '#lib/keyboard.ts';
	import { toggleTheme } from '#lib/theme.ts';
	import SaveDialog from '#lib/components/SaveDialog.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let sidebarOpen = $state(untrack(() => data.settings.sidebarOpen));
	let saveOpen = $state(false);
	const title = $derived(page.url.pathname === '/bookmarklet' ? 'Bookmarklet' : 'Inbox');

	async function saveSettings(patch: Record<string, unknown>) {
		try {
			const response = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(patch)
			});
			if (!response.ok) console.error('Could not save settings', response.status);
		} catch (error) {
			console.error('Could not save settings', error);
		}
	}

	function toggleSidebar() {
		sidebarOpen = !sidebarOpen;
		void saveSettings({ sidebarOpen });
	}

	async function signOut() {
		const result = await authClient.signOut();
		if (result.error) {
			console.error('Could not sign out', result.error);
			return;
		}
		await goto(resolve('/login'));
	}

	onMount(() => {
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (timezone && !data.settings.timezone) void saveSettings({ timezone });

		const unregisterTheme = registerShortcut('t', () => {
			void saveSettings({ theme: toggleTheme() });
		});
		const unregisterSidebar = registerShortcut('[', toggleSidebar);
		const unregisterSave = registerShortcut('a', () => (saveOpen = true));

		return () => {
			unregisterTheme();
			unregisterSidebar();
			unregisterSave();
		};
	});
</script>

<svelte:head>
	<title>Inbox · reader</title>
</svelte:head>

<SaveDialog bind:open={saveOpen} />

<div class="flex h-dvh overflow-hidden bg-bg text-text">
	<aside
		class="flex shrink-0 flex-col border-r border-border bg-side transition-[width] duration-150 ease-out"
		class:w-56={sidebarOpen}
		class:w-12={!sidebarOpen}
	>
		<div class="flex h-[52px] shrink-0 items-center px-2" class:justify-center={!sidebarOpen}>
			{#if sidebarOpen}
				<span
					class="grid h-8 w-8 shrink-0 place-items-center text-[17px] text-accent"
					aria-hidden="true"
				>
					◐
				</span>
				<span class="flex-1 truncate text-[13px] font-semibold tracking-tight">reader</span>
			{/if}

			<Tooltip.Root>
				<Tooltip.Trigger
					type="button"
					class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none"
					aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
					onclick={toggleSidebar}
				>
					<Icon name="panel-left" size={15} />
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						sideOffset={8}
						class="z-50 rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-muted shadow-sm"
					>
						{sidebarOpen ? 'Collapse' : 'Expand'} sidebar <kbd>[</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</div>

		<nav class="mt-1 px-2" aria-label="Navigation">
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}
						<a
							href={resolve('/(app)')}
							{...props}
							aria-current="page"
							class={[
								'flex h-8 items-center gap-2 rounded-md px-2 text-accent hover:bg-hover',
								!sidebarOpen && 'justify-center px-0'
							]}
						>
							<Icon name="inbox" size={16} class="shrink-0" />
							{#if sidebarOpen}
								<span class="flex-1 truncate text-[13px] font-medium">Inbox</span>
								<kbd>g i</kbd>
							{/if}
						</a>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						sideOffset={8}
						class="z-50 rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-muted shadow-sm"
					>
						Inbox <kbd>g i</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</nav>

		{#if sidebarOpen}
			<div class="mt-3 space-y-1.5 px-2">
				<button
					type="button"
					class="h-8 w-full rounded-md border border-border bg-bg text-[12px] font-medium text-body hover:border-muted focus:outline-none"
					onclick={() => (saveOpen = true)}
				>
					+ Article
				</button>
				<button
					type="button"
					disabled
					class="h-8 w-full rounded-md border border-border bg-bg text-[12px] font-medium text-body opacity-55"
				>
					+ Feed
				</button>
			</div>
		{/if}

		<div class="mt-auto border-t border-border p-2">
			{#if sidebarOpen}
				<p class="truncate px-2 pb-2 text-[11px] text-muted" title={data.user.email}>
					{data.user.email}
				</p>
			{/if}

			<Tooltip.Root>
				<Tooltip.Trigger
					type="button"
					class={[
						'flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none',
						!sidebarOpen && 'justify-center px-0'
					]}
					aria-label="Bookmarklet"
					onclick={() => void goto(resolve('/(app)/bookmarklet'))}
				>
					<Icon name="bookmark" size={15} class="shrink-0" />
					{#if sidebarOpen}<span>Bookmarklet</span>{/if}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						sideOffset={8}
						class="z-50 rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-muted shadow-sm"
					>
						Save from anywhere
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<Tooltip.Root>
				<Tooltip.Trigger
					type="button"
					class={[
						'flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-text focus:outline-none',
						!sidebarOpen && 'justify-center px-0'
					]}
					aria-label="Sign out"
					onclick={signOut}
				>
					<Icon name="sign-out" size={15} class="shrink-0" />
					{#if sidebarOpen}<span>Sign out</span>{/if}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						sideOffset={8}
						class="z-50 rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-muted shadow-sm"
					>
						Sign out
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</div>
	</aside>

	<main class="flex min-w-0 flex-1 flex-col">
		<header class="flex h-[52px] shrink-0 items-center border-b border-border px-5">
			<h1 class="text-[13px] font-medium">{title}</h1>
		</header>
		<div class="flex-1 overflow-y-auto">
			{@render children()}
		</div>
	</main>
</div>
