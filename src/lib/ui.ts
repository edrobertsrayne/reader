/**
 * Shared class strings for the app's controls. Sizes come from the type scale and radius tokens in
 * `layout.css`: `text-sm` (meta), `text-base` (UI), `text-md` (titles), `text-lg` (page headings);
 * `rounded-sm` / `rounded-md` / `rounded-lg`. Controls are `h-8`; compact controls inside popovers
 * are `h-7`.
 */

/** The one primary button style: outlined, never solid. */
export const OUTLINE_BUTTON_CLASS =
	'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-bg px-3 text-base font-medium text-text hover:border-muted focus:outline-none focus-visible:border-accent disabled:opacity-50';

/** Secondary action without a border, such as Cancel. */
export const GHOST_BUTTON_CLASS =
	'inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-base font-medium text-muted hover:bg-hover hover:text-text focus:outline-none focus-visible:bg-hover focus-visible:text-text disabled:opacity-50';

/** Square icon-only button. Pair with an aria-label. */
export const ICON_BUTTON_CLASS =
	'grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none focus-visible:bg-hover focus-visible:text-text';

/**
 * One row in the sidebar: a view, a feed or a footer action. Pair it with
 * `SIDEBAR_ITEM_ACTIVE_CLASS` on the current page and `SIDEBAR_ITEM_IDLE_CLASS` otherwise.
 */
export const SIDEBAR_ITEM_CLASS =
	'flex h-8 items-center gap-2 rounded-md text-base focus:outline-none focus-visible:bg-hover';

/** The current sidebar row: a neutral fill and primary text, never the accent. */
export const SIDEBAR_ITEM_ACTIVE_CLASS = 'bg-active font-medium text-text';

/** A sidebar row that is not the current page. */
export const SIDEBAR_ITEM_IDLE_CLASS = 'text-muted hover:bg-hover hover:text-text';

/** Dropdown menu surface and its items. */
export const MENU_CONTENT_CLASS =
	'z-50 rounded-lg border border-border bg-bg p-1 shadow-lg focus:outline-none';
export const MENU_ITEM_CLASS =
	'flex h-8 items-center gap-2 rounded-md px-2 text-base text-text outline-none select-none data-highlighted:bg-hover';

/** Dialog surface, title and description. */
export const DIALOG_CLASS = 'rounded-lg border border-border bg-bg text-text shadow-xl';
/** A padded dialog panel; pair with the positioning classes. */
export const DIALOG_PANEL_CLASS =
	'rounded-lg border border-border bg-bg p-5 text-text shadow-xl focus:outline-none';
export const DIALOG_TITLE_CLASS = 'text-md font-semibold tracking-tight text-text';
export const DIALOG_DESCRIPTION_CLASS = 'mt-1 text-base text-muted';

/** Single-line text field. */
export const INPUT_CLASS =
	'h-8 w-full rounded-md border border-border bg-bg px-2.5 text-base text-text placeholder:text-faint focus:border-accent focus:ring-0 focus:outline-none';

/** Error message box. Errors use `danger`, never the accent. */
export const ALERT_CLASS =
	'rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-base text-danger';

/** Neutral information box. */
export const NOTICE_CLASS =
	'rounded-md border border-border bg-hover px-3 py-2 text-base text-body';

/** Small state badge, such as Inbox or Pinned. */
export const BADGE_CLASS = 'shrink-0 rounded-sm border border-border px-1 text-sm font-medium';

/** One option in a segmented control (the Aa popover, the info rail tabs). */
export const SEGMENT_CLASS =
	'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-base font-medium';

/** Command palette: search field, group heading and result row. */
export const COMMAND_INPUT_CLASS =
	'h-8 w-full bg-transparent text-base text-text placeholder:text-faint focus:ring-0 focus:outline-none';
export const COMMAND_GROUP_CLASS = 'section-label px-2 pt-2 pb-1';
export const COMMAND_ITEM_CLASS =
	'flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-base text-text outline-none select-none data-selected:bg-hover';
