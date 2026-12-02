# inbound-email Worker

Forwards mail received by Cloudflare Email Routing to the reader app. Setup for the whole feature is in the repository README under "Inbound email".

```sh
cd workers/inbound-email
npx wrangler secret put READER_INBOUND_URL      # https://<app host>/api/inbound/email
npx wrangler secret put READER_INBOUND_SECRET   # same value as the app's INBOUND_EMAIL_SECRET
npx wrangler deploy
```

Then, in the Cloudflare dashboard under Email → Email Routing for your receiving domain, set the catch-all rule to **Send to a Worker** and choose `reader-inbound`.

Before relying on it, check two things that Cloudflare's documentation does not state outright:

- A catch-all rule can be set on a subdomain such as `in.reader.example.com`. If the dashboard refuses, the app cannot yet use `reader+<token>@…` addressing: it reads the token from the part before any `+`, so that form would need a small change to `findUserIdByLocalPart` in `src/lib/server/email/address.ts`.
- The Worker can `fetch()` your app. Cloudflare Access, WAF rules or Bot Fight Mode on the app hostname can challenge the request; exempt `/api/inbound/email` if they do. Send a test mail and read `npx wrangler tail`.

Responses the app gives, and what the Worker does with them:

| Status             | Meaning                                             | Worker           |
| ------------------ | --------------------------------------------------- | ---------------- |
| 202                | Stored (or already stored: duplicate delivery)      | accepts          |
| 404                | Unknown address, or inbound email is off            | permanent reject |
| 413                | Message over the size limit                         | permanent reject |
| 401, 415, 429, 5xx | Wrong secret, wrong type, over the daily limit, bug | temporary retry  |
