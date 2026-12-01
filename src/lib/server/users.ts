import { count } from 'drizzle-orm';
import { db } from './db/index.ts';
import { user } from './db/schema.ts';

export function userCount(): number {
	return db.select({ value: count() }).from(user).get()?.value ?? 0;
}
