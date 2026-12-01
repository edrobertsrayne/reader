# AGENTS.md

Guidance for agents working in this repo. The product spec is in `docs/SPEC.md`; read it first.

## Commands

- `npm run dev`: dev server.
- `npm run check`: type check. Must show 0 errors.
- `npm run lint`: Prettier check (currently fails on `.agents/` skill files, not on app code).
- `npm run test:unit`: Vitest. `npm run test:e2e`: Playwright.
- `npm run auth:schema`: regenerates `src/lib/server/db/auth.schema.ts`. Do not hand-edit it. It is excluded from Prettier.
- `npm run prototype` exists only on branch `prototype/ui-exploration`. Run prototypes there, not on main.

## Docs before code

- Svelte and SvelteKit: use the Svelte MCP docs tools. SvelteKit 3 changed some APIs (for example `$app/env`, `goto({ replace, reset })`, `page.url.href`). Check before writing.
- Bits UI: read the component's `llms.txt` before writing code: `https://bits-ui.com/docs/components/<name>/llms.txt`. Index: `https://bits-ui.com/llms.txt`.
- better-auth: read the docs for the feature you touch (IP headers, hooks). Do not write from memory.

## Design rules

- Quiet, muted UI. No purple or violet. Add buttons are outlined, not solid.
- Colours come from the CSS variables exposed through Tailwind `@theme` (`bg-bg`, `text-muted`, `border-border`). No hard-coded colours in components.
- Article typography stays in its own stylesheet, driven by the Aa settings.

## Code rules

- Keep the item model single: saved articles and feed items are both `item` rows, with `savedAt` and `feedId`. Do not add a second table for either.
- Fetching external URLs goes through the one fetch helper that blocks private and link-local addresses, including after redirects. Do not call `fetch` on user URLs directly.
- Extraction goes through the one extractor function, which records `name@version` on each article.
- Background work goes in the `job` table. No external queue.
- The app runs as a single replica on SQLite. Do not add anything that assumes multiple writers.

## Git

- Commit with the eval `commit` namespace when others may be editing the worktree. Do not `git add -A` or `git commit -a`.
- Keep prototypes off main.

## Agent skills

### Issue tracker

GitHub Issues on `edrobertsrayne/reader`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
