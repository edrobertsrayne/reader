# AGENTS.md

Guidance for agents working in this repo. Read `README.md` first for the product overview.

## Commands

- `npm run dev`: dev server.
- `npm run check`: type check. Must show 0 errors.
- `npm run lint`: Prettier check and ESLint. A husky pre-commit hook runs both on staged files via lint-staged; fix failures instead of skipping it with `--no-verify`.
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
- Type sizes come from the scale in `layout.css`, set by the design system artboard "Tokens and components": 12px meta, 13px UI, 15px titles, 20px headings, 28px display. Use `text-sm` (meta, labels, badges, kbd), `text-base` (all UI text and controls), `text-md` (item, dialog and header titles), `text-lg` (page headings), `text-xl` (display). Tailwind's default sizes and `text-[Npx]` values are not available. Change the steps in `layout.css`, not in components.
- Radii are `rounded-sm` (4px), `rounded-md` (6px), `rounded-lg` (10px), `rounded-xl` (12px, dialogs) and `rounded-full`. Controls are `h-8`; compact controls inside popovers are `h-7`. Icons are 16px in icon buttons and 14px next to text.
- Signal colours: `accent` for focus and progress, `success` for done, `warning` for snoozed, `danger` for errors and destructive actions. Borders, not shadows; a shadow only lifts floating layers.
- Use the class constants in `src/lib/ui.ts` for buttons, menus, dialogs, inputs, alerts and badges instead of writing new class strings. Errors use `danger`, never `accent`.
- Group headings use the `section-label` utility (sentence case, muted).

## Code rules

- Keep the item model single: saved articles and feed items are both `item` rows, with `savedAt` and `feedId`. Do not add a second table for either.
- Fetching external URLs goes through the one fetch helper that blocks private and link-local addresses, including after redirects. Do not call `fetch` on user URLs directly.
- Extraction goes through the one extractor function, which records `name@version` on each article.
- Background work goes in the `job` table. No external queue.
- The app runs as a single replica on SQLite. Do not add anything that assumes multiple writers.

## Git

- Commit with the eval `commit` namespace when others may be editing the worktree. Do not `git add -A` or `git commit -a`.
- Keep prototypes off main.

## Pull requests

Attach screenshots with the `gh` CLI's `--attach` flag. Do not commit images, and do not push them to a side branch, to make them render. Run `gh` from inside the repo checkout (it needs the git remote), even when the body file and images live in `/tmp`; absolute paths work.

- Write the body as Markdown that references the local files, with alt text: `![Inbox, dark](./inbox-dark.png)`. Put the body file next to the images; paths in `--body-file` resolve relative to its directory.
- Pass each referenced file with `--attach`. `gh` uploads it and rewrites the reference to the hosted URL. A file the body does not reference is appended to the end instead. You can attach up to 50 files per command, and the same file only once.
  ```sh
  gh pr create --title "..." --body-file shots/body.md \
    --attach shots/inbox-dark.png --attach shots/phone-inbox.png
  ```
- On an existing PR, rewrite the body with `gh pr edit <number> --body-file ... --attach ...`, or add images in a comment with `gh pr comment <number> --attach './after.png#After'`. Without a body flag, `gh pr edit --attach` appends to the current body.
- Alt text goes after `#` on the flag (`--attach './a.png#Alt text'`) and applies only to appended files; a reference already in the body keeps its own alt text. Only images and video are supported, and you need push access to the repository.
- Take screenshots at each artboard's native viewport, in both themes when a change touches colour. Keep them in `/tmp`, not in the repo.
