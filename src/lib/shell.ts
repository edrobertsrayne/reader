import { createContext } from 'svelte';

/**
 * Actions the app frame owns and the page content can trigger. The layout sets this once; the list
 * header uses it for search, the sidebar toggle and Save, and the library page uses it for Add feed.
 */
export type ShellContext = {
	sidebarOpen: () => boolean;
	toggleSidebar: () => void;
	openPalette: () => void;
	openSave: () => void;
	openAddFeed: () => void;
	openHelp: () => void;
	setBulkActive: (active: boolean) => void;
};

export const [getShell, setShell, hasShell] = createContext<ShellContext>();
