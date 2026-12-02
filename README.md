# reader

Self-hosted, single-user read-it-later app, inspired by Readwise Reader and Inbox by Gmail. Save web articles by URL and subscribe to RSS, Atom and JSON Feed. Everything lands in one inbox that you triage with the keyboard: done, snooze, pin.

## Features

- One inbox. Feed items and saved articles are both items; state is `inbox`, `snoozed` or `done`, with pin and read/unread tracked separately.
- Save an article by URL (`a`) or add a feed by feed or site URL (`shift+a`, with feed discovery and OPML import). Bookmarklet opens `/save?url=…` on the app's own origin.
- Feeds (RSS, Atom, JSON Feed) are polled every 30 minutes with ETag and Last-Modified, deduped by GUID or link, with error backoff. Feed items untouched for 30 days become done (per-feed setting).
- Snooze presets, server-side one-level undo, auto-done.
- Reader view extracted with `@mozilla/readability`, sanitized with DOMPurify, with an opt-in Playwright "Try harder" extractor. Typography (Aa) settings are stored server-side.
- Full-text search over title, author, site and article text (SQLite FTS5).
- Light and dark themes (follows system, `t` toggles). Responsive below 768px.
- URL fetching blocks private, loopback and link-local addresses, including after redirects. 15s timeout, 5MB limit.

### Shortcuts

`j`/`k` move, `o`/`Enter` open, `u`/`Esc` back, `e` done and next, `z` undo, `b` snooze, `p` pin, `x` select, `shift+u` mark unread, `v` open original, `ctrl+k`/`cmd+k` command palette, `/` search, `a` save article, `shift+a` add feed, `g i|s|d|p|a` go to inbox/saved/done/pinned/all, `[` sidebar, `]` info rail, `t` theme, `?` help.

## Stack

SvelteKit 3 (Svelte 5 runes), Drizzle on SQLite (better-sqlite3), better-auth (email and password), Tailwind 4, Bits UI, Vitest, Playwright, `@sveltejs/adapter-node`.

It runs as a single replica on SQLite. Background work (feed polling, extraction, snooze wake-ups) is stored in the `job` table; there is no external queue.

## Getting started

Requires Node 26.

```sh
npm install
cp .env.example .env   # then fill in the values below
npm run db:push        # create the local SQLite database
npm run dev
```

### Environment

| Variable             | Description                                                         |
| -------------------- | ------------------------------------------------------------------- |
| `DATABASE_URL`       | SQLite file path, e.g. `local.db` (`/data/reader.db` in production) |
| `ORIGIN`             | Public origin of the app, e.g. `https://reader.example.com`         |
| `BETTER_AUTH_SECRET` | 32+ characters of high-entropy randomness                           |

The first account created becomes the owner; sign-up is closed afterwards.

## Scripts

| Command               | Purpose                                                          |
| --------------------- | ---------------------------------------------------------------- |
| `npm run dev`         | Dev server                                                       |
| `npm run build`       | Production build                                                 |
| `npm start`           | Run the production build (`node build`)                          |
| `npm run check`       | Type check                                                       |
| `npm run lint`        | Prettier check and ESLint                                        |
| `npm run format`      | Format with Prettier                                             |
| `npm run test:unit`   | Vitest                                                           |
| `npm run test:e2e`    | Playwright                                                       |
| `npm run db:generate` | Generate Drizzle migrations                                      |
| `npm run db:studio`   | Drizzle Studio                                                   |
| `npm run auth:schema` | Regenerate `src/lib/server/db/auth.schema.ts` (do not hand-edit) |

## Deployment

Designed for Dokploy behind a Cloudflare Tunnel (`cloudflared` in the same Docker network, pointing at the app container), built with Railpack.

- Mount a named volume at `/data`. Set `ORIGIN=https://<hostname>`, `DATABASE_URL=/data/reader.db` and `BETTER_AUTH_SECRET`.
- Start command is `npm start` (`node build`). Node version comes from `engines` in `package.json`.
- Health check: `/healthz` (checks the database responds).
- Migrations are applied at startup. SQLite runs in WAL mode; run one replica only.
- Backups: nightly SQLite online backup to `/data/backups/reader-YYYYMMDD.db`, keeping 14.
- "Try harder" needs Chromium: set `RAILPACK_NODE_PLAYWRIGHT_INSTALL=1` as a build env. Without it the button is hidden.
- Cloudflare: turn Rocket Loader and Email Address Obfuscation off (they rewrite HTML and break the CSP). Proxy read timeout is 125s, so long work runs as jobs.
- The client IP is read from `cf-connecting-ip`, which is only trustworthy if clients reach the app solely through the tunnel.
- better-auth is the only gate. Create the owner account immediately after the first deploy: until it exists, anyone who reaches the hostname can claim it.

## Contributing

Agents and contributors: read [`AGENTS.md`](AGENTS.md) first.
