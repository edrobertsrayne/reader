import type { User, Session } from 'better-auth';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
		}

		// interface Error {}
		// interface PageData {}
		interface PageState {
			/** The view a search was opened from, so Esc can return there. */
			searchFrom?: string;
		}
		// interface Platform {}
	}
}

export {};
