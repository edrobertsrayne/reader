/**
 * Shared class strings for the app's controls. Sizes come from the type scale and radius tokens in
 * `layout.css`: `text-sm` (meta), `text-base` (UI), `text-md` (titles), `text-lg` (page headings);
 * `rounded-sm` / `rounded-md` / `rounded-lg` / `rounded-xl`. Controls are `h-8`; compact controls
 * inside popovers and filter chips are `h-7`.
 */

/** The one primary button style: outlined, never solid. */
export const OUTLINE_BUTTON_CLASS =
	'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-bg px-3 text-base font-medium text-text hover:border-muted focus:outline-none focus-visible:border-accent disabled:opacity-50';

/** Secondary action without a border, such as Cancel. */
export const GHOST_BUTTON_CLASS =
	'inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-base font-medium text-muted hover:bg-hover hover:text-text focus:outline-none focus-visible:bg-hover focus-visible:text-text disabled:opacity-50';

/** Destructive confirm button. Errors and destructive actions use `danger`, never the accent. */
export const DANGER_BUTTON_CLASS =
	'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-danger/40 bg-bg px-3 text-base font-medium text-danger hover:border-danger hover:bg-danger/5 focus:outline-none focus-visible:border-danger disabled:opacity-50';

/** Square icon-only button. Pair with an aria-label. */
export const ICON_BUTTON_CLASS =
	'grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-text focus:outline-none focus-visible:bg-hover focus-visible:text-text';

/** Dropdown menu surface and its items. */
export const MENU_CONTENT_CLASS =
	'fx-menu z-50 rounded-lg border border-border bg-bg p-1 shadow-lg focus:outline-none';
export const MENU_ITEM_CLASS =
	'flex h-8 items-center gap-2 rounded-md px-2 text-base text-text outline-none select-none data-highlighted:bg-hover';

/** Dim backdrop behind a dialog or sheet. Add the z-index the surface needs. */
export const OVERLAY_CLASS = 'fx-overlay fixed inset-0 bg-overlay';

/** Dialog surface, title and description. */
export const DIALOG_CLASS = 'fx-dialog rounded-xl border border-border bg-bg text-text shadow-xl';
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
export const BADGE_CLASS =
	'shrink-0 rounded-sm border border-border px-1 text-sm font-medium tracking-wide uppercase';

/** One option in a segmented control (the Aa popover, the info rail tabs). */
export const SEGMENT_CLASS =
	'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-base font-medium';

/** Command palette: search field, group heading and result row. */
export const COMMAND_INPUT_CLASS =
	'h-full w-full border-0 bg-transparent text-md text-text placeholder:text-faint focus:border-0 focus:ring-0 focus:outline-none';
export const COMMAND_GROUP_CLASS = 'section-label relative px-2 pt-2 pb-1';
export const COMMAND_ITEM_CLASS =
	'group relative flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-base text-text outline-none select-none';

/** Filter chip (All, New, Feeds, Saved). Combine with CHIP_ON_CLASS or CHIP_OFF_CLASS. */
export const CHIP_CLASS =
	'flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-base font-medium focus:outline-none focus-visible:border-accent';
export const CHIP_ON_CLASS = 'border-border bg-kbd text-text';
export const CHIP_OFF_CLASS = 'border-transparent text-muted hover:text-text';
