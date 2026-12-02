# Design: email inbox for newsletters

Status: proposed. Owner: single user. Scope: receive newsletters and other subscription email into the existing inbox, as a replacement for Readwise Reader's `@feed.readwise.io` address.

## Goals

- A private address (for example `k7q2m9xr@in.example.com`) that can be given to newsletter sign-up forms, or used as a Gmail auto-forward destination.
- Each received message becomes an `item` in the inbox, triaged like any feed item (done, snooze, pin, search, auto-done).
- Messages are grouped by sender, and each sender behaves like a feed: it has a title, a favicon, a feed page, auto-done days and unsubscribe.
- Nothing new is exposed to the internet except one authenticated HTTPS endpoint. The Cloudflare Tunnel stays as it is.

## Non-goals (v1)

- Sending mail of any kind, including replies.
- Clicking confirmation links automatically. Readwise does this for Gmail; this app does not (see [Security](#security)).
- Treating a manually forwarded email as a saved article. That is phase 2.
- Attachments, and inline `cid:` images. Both are dropped in v1.
- An image proxy.

## Why this approach

The app is reachable only through a Cloudflare Tunnel, which makes outbound connections only. A tunnel can't expose a public SMTP listener, so mail has to arrive over HTTPS. Cloudflare Email Routing accepts the SMTP delivery, and an Email Worker forwards the raw message to the app. The domain is already on Cloudflare, so there's no new vendor. Single-user volume fits the free tier. The full comparison of options is in the conversation that produced this doc.

Facts this design relies on, from Cloudflare's docs:

- Inbound messages are limited to 25 MiB.
- Catch-all and plus addressing (RFC 5233) are supported.
- The handler gets `message.raw` (a stream) and `message.rawSize`.
- `message.setReject(reason)` returns a permanent 5xx to the sender. A thrown exception returns a temporary 4xx, so the sending server retries.
- Handlers can be invoked more than once for the same message, so the receiving side must be idempotent.
- The Workers Free plan allows 10 ms of CPU per invocation, which is why the Worker forwards raw bytes and does no parsing.

## Flow

```
sender MTA ──SMTP──▶ Cloudflare Email Routing (MX for in.example.com)
                         │ catch-all → Email Worker
                         ▼
                    Worker: size check, POST raw MIME
                         │ HTTPS through the existing hostname
                         ▼
              POST /api/inbound/email   (shared-secret auth)
                         │ store raw message, enqueue job, 202
                         ▼
              job "ingest_email": parse → resolve sender feed → render → insert item
```

## Cloudflare setup

1. Use a subdomain, `in.<domain>`, so mail for the apex (personal mail, Google Workspace and so on) is untouched.
2. Enable Email Routing for that subdomain. Cloudflare adds the MX and SPF records.
3. Add a catch-all rule with the action "Send to a Worker", pointing at `reader-inbound`.
   - **Verify during setup:** that the dashboard allows a catch-all on a subdomain. The Wrangler docs mention apex domains only.
   - Fallback if it doesn't: create one address, `reader@in.<domain>`, enable subaddressing, and use `reader+<token>@in.<domain>` as the address. Some sign-up forms reject `+`, which is why catch-all is preferred.
4. Give the Worker two settings:
   - `READER_INBOUND_URL`: `https://<app host>/api/inbound/email`
   - `READER_INBOUND_SECRET`: a secret, stored as a Worker secret.

### Worker (`workers/inbound-email/src/index.ts`)

The Worker lives in this repo, with its own `wrangler.toml`, so it is versioned alongside the endpoint it calls.

```ts
const MAX_BYTES = 12 * 1024 * 1024; // keep in step with the app's BODY_SIZE_LIMIT

export default {
	async email(message, env) {
		if (message.rawSize > MAX_BYTES) {
			message.setReject('Message too large');
			return;
		}

		// Buffer the stream: the body needs a known length, and it can be read only once.
		const raw = await new Response(message.raw).arrayBuffer();

		const response = await fetch(env.READER_INBOUND_URL, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${env.READER_INBOUND_SECRET}`,
				'content-type': 'message/rfc822',
				'x-envelope-to': message.to,
				'x-envelope-from': message.from
			},
			body: raw
		});

		if (response.status === 404) return message.setReject('Unknown address');
		if (response.status === 413) return message.setReject('Message too large');
		// Anything else that isn't 2xx is treated as temporary: throwing makes the sender retry.
		if (!response.ok) throw new Error(`reader responded ${response.status}`);
	}
} satisfies ExportedHandler<Env>;
```

**Verify first.** Before building the rest, deploy this Worker against a request-bin URL. Cloudflare's docs don't say outright that email handlers can `fetch()` an external origin, although third-party examples do it.

## App changes

### Configuration

| Variable               | Purpose                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `INBOUND_EMAIL_SECRET` | Shared secret with the Worker. The feature is off, and the UI hidden, while it is unset. |
| `INBOUND_EMAIL_DOMAIN` | `in.example.com`. Used to display the address in Settings.                               |
| `BODY_SIZE_LIMIT=12M`  | adapter-node's request limit, which defaults to 512 KB. Many newsletters exceed that.    |

`BODY_SIZE_LIMIT` applies to every route, including the unauthenticated ones. 12 MB is a modest increase for a single-user app behind Cloudflare. The alternative is `Infinity`, with a per-route check in `handle`. That is more code for little gain.

### Data model

This follows the AGENTS.md rule of a single item model: every message becomes an `item` row. The two new tables hold raw mail and a block list. Neither is a second item table.

**`feed`: add `kind`.**

```ts
kind: text('kind', { enum: ['rss', 'email'] }).notNull().default('rss'),
```

- For email feeds, `url` is a sender key of the form `email:<key>`.
  - `<key>` is the `List-Id` value when the message has one. This is stable across the different From addresses some platforms use.
  - Otherwise it is the lower-cased From address.
  - The existing `(userId, url)` unique index then dedupes senders.
- `siteUrl` is `https://<From domain>`. It is used once to fetch the favicon through the existing `fetchFavicon`, which goes through the safe fetch helper.
- `title` is the From display name, falling back to the address.
- These places must skip email feeds (`kind = 'email'`):
  - `ensureFeedJobs`
  - `schedulePoll` callers
  - `pollFeedOnce`
  - OPML export
  - the feed page's polling and error UI

**`inbound_message`: raw mail staging.**

```ts
export const inboundMessage = sqliteTable(
	'inbound_message',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Message-ID header without angle brackets; sha256 of the raw bytes when absent. */
		messageId: text('message_id').notNull(),
		envelopeFrom: text('envelope_from'),
		envelopeTo: text('envelope_to').notNull(),
		/** Raw RFC 822 bytes. Nulled after 30 days by the daily expiry job. */
		raw: blob('raw', { mode: 'buffer' }),
		status: text('status', { enum: ['queued', 'ingested', 'blocked', 'failed'] }).notNull(),
		itemId: text('item_id'),
		error: text('error'),
		receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [uniqueIndex('inbound_user_message_idx').on(t.userId, t.messageId)]
);
```

Keeping the raw message, rather than putting it in the job payload, means:

- job rows stay small;
- duplicate deliveries are rejected at the door;
- messages can be re-rendered when the renderer improves, the same way `extractor@version` allows re-extraction.

**`inbound_block`: unsubscribed senders.**

```ts
export const inboundBlock = sqliteTable(
	'inbound_block',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		senderKey: text('sender_key').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [uniqueIndex('inbound_block_idx').on(t.userId, t.senderKey)]
);
```

**`settings`: add `inboundToken`.**

```ts
inboundToken: text('inbound_token'), // 16 chars of lower-case base32; null until first enabled
```

The address is `<inboundToken>@<INBOUND_EMAIL_DOMAIN>`. Regenerating the token stops the old address working. Every list then has to be updated, so the UI warns before regenerating.

**Email items.**

| Column                                       | Value                                                                                  |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| `url`, `normalizedUrl`                       | `mid:<message-id>` (the RFC 2392 URI for a message). Unique per user, so dedupe works. |
| `feedId`, `guid`                             | The sender feed and the Message-ID. `item_feed_guid_idx` gives a second dedupe guard.  |
| `title`                                      | The Subject, with `Fwd:`/`FW:` prefixes removed, falling back to "(no subject)".       |
| `author`                                     | The From display name.                                                                 |
| `siteName`, `sourceName`, `sourceFaviconPng` | Copied from the feed, as feed items do today.                                          |
| `publishedAt`                                | The `Date` header, falling back to the received time.                                  |
| `excerpt`, `wordCount`, `leadImageUrl`       | From rendering.                                                                        |
| `extractStatus`                              | `ok`, or `failed` with `extractError` set.                                             |
| `state`, `enteredInboxAt`                    | `inbox`, received time. `savedAt` is null.                                             |

`mid:` is not http(s). The reader and the list need a small `hasOriginal(item)` helper that hides "Open original" (`v`), the original-link header and `withoutScheme(item.url)` for these items. `hostname(item.url)` fallbacks are rarely hit, because `sourceName` is always set.

### Endpoint: `POST /api/inbound/email`

`src/routes/api/inbound/email/+server.ts` does no MIME parsing. Steps, in order:

1. Return 404 if `INBOUND_EMAIL_SECRET` is unset, so the feature is invisible when disabled.
2. Compare the bearer token with `crypto.timingSafeEqual`. On mismatch, return 401.
3. Check that `content-type` is `message/rfc822`; otherwise return 415. This type isn't one of the form content types covered by SvelteKit's cross-origin form check. **Verify** that the check doesn't apply.
4. Take the local part of `x-envelope-to`, minus any `+suffix`. Find the user whose `settings.inboundToken` matches. If none, return 404, which the Worker turns into a permanent reject.
5. Read the body. Return 413 if it's over the limit. adapter-node enforces this already; the check guards dev.
6. Read `Message-ID` cheaply by scanning the header block up to the first blank line. If there isn't one, use the sha256 of the body.
7. Rate limit: if more than 500 messages for this user arrived in the last 24 hours, return 429. The Worker throws, and the sender retries later.
8. Insert the `inbound_message` row. A unique violation means a duplicate delivery: return 202 without enqueueing.
9. Call `enqueueJob('ingest_email', { inboundMessageId })` and return 202.

### Job: `ingest_email`

Lives in `src/lib/server/email/ingest.ts`, registered in `boot.ts` next to the other jobs.

1. Load the row. Do nothing unless its status is `queued`.
2. Parse with `postal-mime`. Cloudflare recommends it, it has no dependencies, and it runs in Node. **Verify** Node support when adding it. The fallback is `mailparser`.
3. Work out the sender key (`List-Id`, else the From address). If the key is in `inbound_block`, set the status to `blocked` and stop.
4. Find or create the `feed` row (`kind = 'email'`). For a new feed, fetch the favicon from `siteUrl`, ignoring failures.
5. Render (next section).
6. In one transaction, insert the `item` and `item_content` rows; the existing FTS triggers index them. Then set the message status to `ingested` and record `itemId`.
7. Errors:
   - A parse failure is a `PermanentJobError`. Set the status to `failed`, keep the raw message, and show the failure in Settings.
   - Any other error retries under the existing job policy.

The daily `expire_feed_items` pass also nulls `raw` on rows older than 30 days. Email items already follow per-feed auto-done, because they are feed items.

### Rendering

Newsletter HTML is table layouts, inline styles, hidden preheaders and tracking pixels. Rendering keeps to the existing rule: one extractor, which records `name@version`.

1. Pick the HTML part. If there's only text, escape it, turn paragraphs into `<p>` and link bare URLs.
2. Pre-clean in jsdom. This must run before the sanitizer removes `style`, because it relies on styles:
   - remove elements hidden with `display:none` or `max-height:0`, which is where preheader text goes;
   - remove images of 3×3 px or smaller, which are tracking pixels;
   - unwrap layout tables (`role="presentation"`, or a table with no `th` and a single column) into `div`s.
3. Call `extract(baseUrl, html, EMAIL_EXTRACTOR)`, with `baseUrl = siteUrl` and `EMAIL_EXTRACTOR = 'email@1'`. This sends email through the one Readability + DOMPurify path.
4. If Readability throws, or keeps less than 50% of the words in the pre-cleaned body, use `sanitizeArticleHtml` on the whole pre-cleaned body instead. Feed summaries already set this precedent. Record `email-full@1` so the choice can be seen and re-run later.
5. `cid:` images are dropped, because `imageSource` rejects non-http sources. Remote images keep `referrerpolicy="no-referrer"` and lazy loading, and the CSP already allows `img-src *`.

Fixture tests for the renderer are the main quality lever; see [Testing](#testing).

### UI

- **Settings → Email.**
  - Shows the address, with a copy button.
  - "Generate address" and "Regenerate", with a confirmation before regenerating.
  - A short how-to: subscribe with the address, or set it as a Gmail auto-forward target. Gmail sends a verification link, which arrives as an inbox item to open and click.
  - A list of the last 20 messages that failed or were blocked.
- **Sidebar and feed list.** Email feeds sit with RSS feeds, with a small mail icon that uses existing tokens. The feed page reuses rename, auto-done and "mark all done".
- **Unsubscribe on an email feed.**
  - Runs the existing `unsubscribeFeed`, with its undo, and also inserts an `inbound_block` row. Undo removes the block.
  - Copy for the dialog: "Future email from this sender will be dropped."
- **Reader.** Hide "Open original" when `hasOriginal(item)` is false. Everything else is unchanged.

## Security

- **Endpoint.** It is reachable without a session but needs the shared secret. Without the secret, a known address is useless. With the secret but an unknown address, the request gets a 404 and no other information.
- **Address.** The token has about 80 bits of randomness. As with Readwise, the random address is the spam control; regenerating it is the escape hatch, and blocking handles single senders.
- **HTML.** All mail HTML goes through the existing DOMPurify policy. No scripts, styles, forms or iframes reach the reader.
- **No automatic link-clicking.** Opening URLs from inbound mail on the server would let anyone who learns the address make the app fetch URLs of their choosing. The safe fetch helper limits this to public hosts, but there's no need for it. Confirmation emails arrive as items and the owner clicks the link. A later option is a narrowly allowlisted auto-confirm for Gmail forwarding only.
- **Privacy.** Remote images still load when an item is opened, which tells the sender the message was opened and from what IP. Tracking pixels are removed; content images are not. An image proxy through the safe fetch helper is phase 3.
- **Sender authenticity.** v1 doesn't check DKIM or DMARC. Phase 2 could record the first `Authentication-Results` header stamped by `mx.cloudflare.net` and flag items that fail all three checks.

## Testing

**Unit (Vitest)**, with `.eml` fixtures in `src/lib/server/email/fixtures/`:

- a Substack newsletter, a Buttondown newsletter and a heavy table-layout newsletter;
- a text-only message, and one without a Message-ID;
- a Gmail forwarding-verification message;
- a duplicate delivery.

They assert:

- the sender key;
- feed reuse;
- title and author;
- preheader and tracking-pixel removal;
- the Readability-versus-fallback choice and the `extractor` label;
- that duplicates are not inserted;
- that blocked senders are dropped.

**Endpoint:**

- 401 for a wrong secret;
- 404 for an unknown token, or when the feature is disabled;
- 415 for a wrong content type;
- 202 with no second item for a duplicate;
- 429 over the rate limit.

**e2e (Playwright).** POST a fixture with the test secret, advance the job runner with the existing test clock hook, and check that the item appears in the inbox and opens in the reader without an "Open original" link.

**Worker.** Run a manual check with `wrangler dev` plus one live message to a staging address before switching the MX.

## Phases

1. **MVP.**
   - Worker
   - endpoint
   - `inbound_message`
   - `ingest_email`
   - email feeds
   - renderer
   - Settings address
   - block on unsubscribe
   - `hasOriginal`
2. **Polish.**
   - **Forwarded articles:** mail from the owner's own address, or sent to `<token>+save@…`, becomes a saved item (`savedAt` set, `feedId` null). If the body is essentially one link, it goes through `saveArticle` instead.
   - **"View online" links:** detected and used as `item.url`.
   - **List-Unsubscribe one-click (RFC 8058):** an opt-in checkbox on unsubscribe, POSTed through the safe fetch helper.
   - **DMARC flagging.**
3. **Privacy and fidelity.**
   - an image proxy;
   - `cid:` images served from stored parts, which needs parts kept beyond the 30-day raw retention;
   - an "original layout" view per sender.

## Open questions

1. Subdomain name: `in.<domain>`, or something else?
2. Catch-all addresses, or `reader+<token>@` if the subdomain catch-all isn't available?
3. Should email feeds default to 30-day auto-done like RSS, or have it off? Readwise keeps Feed items until they're triaged.
4. Will you mostly subscribe with the address directly, or auto-forward from Gmail? If forwarding, phase 2's owner-forwarded handling matters more.
