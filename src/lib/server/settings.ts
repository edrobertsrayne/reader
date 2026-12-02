import { eq } from 'drizzle-orm';
import { db } from './db/index.ts';
import {
	defaultTypography,
	settings,
	type Settings,
	type Theme,
	type Typography
} from './db/schema.ts';

const defaults = {
	theme: 'system',
	inboundToken: null,
	sidebarOpen: true,
	infoOpen: true,
	timezone: '',
	typography: defaultTypography
} satisfies Omit<Settings, 'userId'>;

export function getSettings(userId: string): Settings {
	db.insert(settings)
		.values({ userId, ...defaults })
		.onConflictDoNothing()
		.run();

	const row = db.select().from(settings).where(eq(settings.userId, userId)).get();
	if (!row) throw new Error(`Settings for user ${userId} were not created`);

	return row;
}

export type SettingsPatch = {
	theme?: Theme;
	sidebarOpen?: boolean;
	infoOpen?: boolean;
	timezone?: string;
	typography?: Typography;
};

export function updateSettings(userId: string, patch: SettingsPatch): Settings {
	getSettings(userId);

	const values: SettingsPatch = {};
	if (patch.theme !== undefined) values.theme = patch.theme;
	if (patch.sidebarOpen !== undefined) values.sidebarOpen = patch.sidebarOpen;
	if (patch.infoOpen !== undefined) values.infoOpen = patch.infoOpen;
	if (patch.timezone !== undefined) values.timezone = patch.timezone;
	if (patch.typography !== undefined) values.typography = patch.typography;

	if (Object.keys(values).length > 0) {
		db.update(settings).set(values).where(eq(settings.userId, userId)).run();
	}

	return getSettings(userId);
}
