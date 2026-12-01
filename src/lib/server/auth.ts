import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { userCount } from '#lib/server/users.ts';

export const auth = betterAuth({
	baseURL: ORIGIN,
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'sqlite' }),
	emailAndPassword: { enabled: true },
	advanced: {
		// The Cloudflare Tunnel is the only way in, so this header is trustworthy.
		ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] }
	},
	databaseHooks: {
		user: {
			create: {
				before: () => {
					if (userCount() > 0) {
						throw new APIError('FORBIDDEN', { message: 'Sign-up is closed' });
					}
					return Promise.resolve();
				}
			}
		}
	},
	plugins: [
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
