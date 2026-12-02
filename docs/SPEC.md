# reader: spec

Self-hosted read-it-later app, inspired by Readwise Reader and Inbox by Gmail. Single user. Saves web articles by URL and subscribes to RSS, Atom and JSON Feed. No PDFs and no uploads in v1.

Prototypes that settled the design live on branch `prototype/ui-exploration` (not on main).

## Product

### Model

- One inbox. Feed items arrive in it. Saved articles are items with `savedAt` set.
- Item `state`: `inbox`, `snoozed`, `done`. Pin is a flag. Read/unread is tracked separately.
- Sort by `enteredInboxAt`.
- Each feed is a folder in the sidebar (flat, alphabetical) showing all its items in every state. Saved is a folder without unsubscribe.
- Feed menu: unsubscribe (keeps pinned, snoozed, done and opened items; undo toast), rename, auto-done days, open site, view errors, mark all done.

### Adding

- `a`: save an article by URL. If the URL is a feed, show an error that hints at `shift+a`.
- `shift+a`: add a feed. Accepts a feed URL or a site URL (feed discovery). OPML import link.
- Sidebar outlined buttons: "+ Article" and "+ Feed".
- Bookmarklet: opens `/save?url=…` as a popup on the app's own origin, uses the login cookie, closes after about 1.5s.

### Duplicates

- Normalize URLs: strip `utm_*` and `fbclid`, drop fragment, use canonical link, strip trailing slash.
- Saving an existing URL moves it to the top and sets `savedAt`.
- A feed item whose URL matches a saved item is skipped.

### Triage

- Snooze presets: later today (+3h, rounded to the hour, after 18:00 becomes tomorrow), tomorrow 08:00, this weekend (Sat 08:00, weekend becomes next Sat), next week (Mon 08:00), someday (random 1–3 months), pick date. Uses the user's timezone.
- Done with `e` (also moves to next item). Undo with `z`.
- Undo is server-side, one level, about 8s toast. Unsubscribe uses the same mechanism.
- Auto-done: feed items untouched for 30 days become done. Per-feed setting, can be off. Never applies to saved items.

### Reading

- Extraction: `@mozilla/readability` with jsdom, DOMPurify sanitizing. Playwright as opt-in "Try harder". Behind one internal function. Store extractor name and version with each article.
- Failed extraction keeps the item and shows "couldn't extract" with Try harder and Open original.
- Images load from the original site without a referrer.
- Reading view: serif title, uppercase kicker, byline, lead image, serif body 21px, 62ch, line height 1.85. Collapsible sidebar (56px icon rail, collapsed by default) and info rail (280px, open by default). Contents tab if the article has 3+ headings, otherwise Info.
- Aa panel: Serif/Sans, size 14–26, width Narrow/Normal/Wide, line height Tight/Normal/Loose. Stored server-side, remembered across articles and reloads.

### Search

- SQLite FTS5 over title, author, site and article text, across all states.

### Feeds

- Poll every 30 minutes. Use ETag and Last-Modified. Dedupe by GUID, falling back to link.
- Error backoff. Import the latest 10 items on subscribe.
- Favicons fetched once at subscribe, stored as 32px images, fall back to a coloured initial badge.

### Refresh

- Inbox reloads on window focus and every 60s while visible. 50 rows per page. New items are inserted at the top quietly and never move the selected row.

### Timezone

- Detected in the browser at first login, editable in settings.

### Shortcuts (fixed, not customizable)

`j`/`k` move, `o`/`Enter` open, `u`/`Esc` back, `e` done and next, `z` undo, `b` snooze, `p` pin, `x` select, `shift+u` mark unread, `v` open original, `/` search, `a` save article, `shift+a` add feed, `g i|s|d|p|a` go to inbox/saved/done/pinned/all, `[` sidebar, `]` info rail, `t` theme, `?` help.

### Theme and visuals

- Mono palette with slate accent (`#3d5a80` light, `#93abc9` dark). Follows system, `t` toggles, remembered.
- Quiet, muted UI. No purple or violet. Add buttons are outlined, not solid.
- Two-line rows: source and date, bold title, muted excerpt, reading time or progress, small thumbnail.
- Palette is CSS variables, exposed to Tailwind v4 via `@theme`. Article typography is its own stylesheet driven by the Aa variables.
- Below 768px: sidebar is a drawer (☰), info panel is a bottom sheet (ⓘ), no thumbnails, done/snooze/pin in the reader toolbar, no swipe in v1.

## Technical

### Stack

SvelteKit 3 with Svelte 5 runes, Drizzle on SQLite (better-sqlite3), better-auth (email and password), Tailwind 4, Vitest, Playwright, `@sveltejs/adapter-node`.

UI libraries: Bits UI for dialogs, popovers, dropdown menus, date picker and tooltips. svelte-sonner for toasts, styles disabled. Everything else hand-built.

### Data

- `user`, `session`, `account`, `verification` (better-auth, generated into `src/lib/server/db/auth.schema.ts`).
- `feed`: subscription, URL, title, favicon, auto-done days, validators (ETag, Last-Modified), error state.
- `item`: unified saved and feed items. `feedId` nullable, `savedAt`, `state`, `enteredInboxAt`, `snoozeUntil`, `doneReason`, `pinned`, `readAt`, `progress`, `extractStatus`, normalized URL, GUID.
- `item_content`: sanitized HTML and `extractor` as `name@version`.
- `settings`: theme, typography JSON, sidebarOpen, infoOpen, timezone.
- `job`: `kind`, payload, status, attempts, runAt. Kinds: `poll_feed`, `extract`, `wake_snoozed`, `expire_feed_items`. The app polls the table every few seconds. Retries with backoff. No external queue.
- FTS5 table over item text, kept in sync with triggers.

### Fetching and safety

- Block private, loopback and link-local addresses, including after redirects. Mandatory, because Dokploy's Docker networks are private.
- 15s timeout, 5MB limit. Identify as `reader/0.1 (+self-hosted)`.
- Sanitize: remove script, style, form and event handlers. Replace iframes with links.
- CSP: scripts from self only; images from any origin.

### Auth

- Email and password via better-auth.
- Sign-up is allowed only while there are zero users. The first account is the owner. Enforced by a better-auth hook.
- Client IP is read from `cf-connecting-ip` via `advanced.ipAddress.ipAddressHeaders` (better-auth docs). Only valid because clients can reach the app only through the tunnel.

### Deployment

- Dokploy on a server, Cloudflare Tunnel (`cloudflared`) in the same Docker network, pointing at the app container. No public Dokploy domain or port for the app.
- No Cloudflare Access for now. better-auth is the only gate, so owner-only sign-up must ship before the first deploy. Until the owner account exists, anyone who reaches the hostname can claim it: create it immediately after the first deploy.
- Cloudflare: Rocket Loader and Email Address Obfuscation off (they rewrite HTML and break the CSP). Proxy read timeout is 125s; long work runs as jobs.
- Built by Railpack (Dokploy build type). Node version from `engines` in `package.json`; start command is the `start` script (`node build`), which also stops Railpack serving the Vite output as a static site. `.dockerignore` limits the build context.
- The build has no runtime env or volume: `src/env.ts` makes variables optional only while building, and the build opens an in-memory database.
- Named Docker volume `reader-data` mounted at `/data`. Env: `ORIGIN=https://<hostname>`, `DATABASE_URL=/data/reader.db`, `BETTER_AUTH_SECRET`.
- "Try harder" ships only when the build enables Railpack's Playwright integration (`RAILPACK_NODE_PLAYWRIGHT_INSTALL=1` as a build env). Without Chromium the app boots normally and hides the button.
- SQLite in WAL mode. One replica only.
- Health check: `/healthz`, which checks the database responds.
- Backups: nightly SQLite online backup to `/data/backups/reader-YYYYMMDD.db`, keep 14. Dokploy volume backup of `reader-data` to Cloudflare R2 (S3-compatible), fast mode.
- Migrations: `drizzle-kit generate` output applied at startup.

### Tests

- Vitest for URL normalization, snooze times (timezone and weekends), feed parsing and dedupe, 30-day expiry, retry rules.
- Playwright for: save, read, done, undo; subscribe and poll; snooze and wake.

## Build order

1. Foundation: adapter-node, Railpack build, schema and migrations, owner-only sign-up, app shell with tokens, light and dark, collapsible sidebar.
2. Save and read.
3. Triage.
4. Feeds (`feedsmith`).
5. Search.
6. Capture: bookmarklet, Try harder.

## Decided late

- Feed parsing: `feedsmith` (MIT). RSS, Atom, JSON Feed, RDF.
- Bits UI: `^2.22.0`; the lockfile pins the exact version.
