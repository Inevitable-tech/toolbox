# Backend integration

Use PostgreSQL 14 or newer. Run each file in `db/migrations` once in filename order with `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_toolbox.sql`. For Neon use the TLS connection URL. The Node runtime uses `postgres` 3 and `next-auth` 4.

Set `DATABASE_URL`, `NEXTAUTH_URL` (public HTTPS origin), `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EXA_API_KEY`, and `CRON_SECRET` on the server. Register `/api/auth/callback/google` at the app origin as the Google OAuth redirect URI. Schedule an authenticated GET to `/api/internal/worker` every minute with `Authorization: Bearer <CRON_SECRET>`. Each invocation drains due jobs with leases and bounded retry delays. Monitor creation needs a publicly reachable HTTPS callback at `/api/webhooks/exa`.

| Method | Route | Contract |
| --- | --- | --- |
| GET | /api/session | Returns user with id, email, name and image, or null in the user field |
| GET | /api/auth/signin/google | Opens Google sign in through the provider form. The NextAuth client can call signIn("google") and signOut(). |
| GET | /api/tools | Returns tools array, newest saved first, including the full offline directory |
| POST | /api/tools | Send JSON with url. Returns tool and created. Repeat saves return HTTP 200, new saves return 201. |
| GET | /api/tools/[id] | Returns tool, notes, events, nextCursor. Community observations are included on detail only. |
| POST | /api/tools/[id] | Request community feedback refresh. A successful sample can refresh once per day. |
| PATCH | /api/tools/[id] | Save the caller's X prompt title, text and category using the current version. |
| DELETE | /api/tools/[id] | Remove the caller's bookmark and its private notes. The worker removes the remote monitor when no bookmarks remain. |
| GET, POST | /api/tools/[id]/notes | List notes or create one with body. Returns notes or note. |
| PATCH, DELETE | /api/tools/[id]/notes | Send id and version. PATCH also takes body. A stale version returns 409 with the current note. |
| GET | /api/feed | Returns events and nextCursor. Optional query parameters are toolId, kind (feature or update) and cursor. |

Cards contain id, url, domain, name, description, bannerUrl, detail, community, savedAt and lastCheckedAt. Detail includes available official links as githubUrl, xUrl and sourceUrl. For funded bookmarks with no existing cover, the worker queues a capture using Toolbox’s dedicated [Cloudflare Browser Run worker](../capture-worker). Set `CAPTURE_WORKER_URL` to the HTTPS origin of the deployed Toolbox capture worker and `CAPTURE_WORKER_TOKEN` to its `CAPTURE_TOKEN` secret. Apply migration 006 before deploying the app. The worker stores the validated first viewport JPEG in PostgreSQL. Missing, blocked, or unreadable captures display the bundled placeholder. Provider failures use the existing job retry schedule. GitHub repository covers prefer a README screenshot or image and fall back to the GitHub social card.

In Exa mode, metadata uses [Exa structured summaries](https://exa.ai/docs/contents/quickstart) and accepts only exact passages from the selected official page. Description, features and useCases share detail.sourceUrl as evidence. Empty fields indicate missing evidence. Exa bills summary generation separately.

Set `TWITTERAPI_IO_KEY` on the server to import public X post text for funded bookmarks. Apply migration 008 to enable direct editing of a prompt’s title, category, and text. Edits belong to the saved bookmark and are private to its owner.

Community includes status, checkedAt, windowDays, sampleSize, counts and positiveRate (0 to 1). The configured extractor identifies firsthand experience, benefits and drawbacks in the source language. The worker verifies quoted passages against the post text and requires author, date and platform. Attribution and interpretation still rely on indexed text and model judgment. The detail response includes observations, positives and negatives with original evidence links. unavailableSources names platforms with failed requests or missing content. Zero qualifying authors yields empty after successful searches or unavailable for incomplete coverage. Fewer than five sampled authors yields insufficient. Run fixture tests with Node 22.18 or newer using `node --test lib/server/enrichment.test.mjs`. Notes contain id, toolId, body, version and updatedAt. Events include id, toolId, toolName, title, summary, url, kind, at and basis.

Production verification requires live Google consent, Neon connectivity, an Exa account with Monitors enabled, and reception of a genuine signed completed run. No credentials belong in browser bundles.


## Website capture worker

From `capture-worker/`, run `npm ci`, then `npx wrangler deploy`. Set a unique secret of at least 32 characters with `npx wrangler secret put CAPTURE_TOKEN` and configure the matching app variables above. [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/puppeteer/) provides the browser binding. The worker returns one 1280 × 800 viewport JPEG and reports blocked pages with HTTP 422.

## Agent enrichment

Mastra 1.86 requires Node 22.13 or newer. The most recent successful Railway build inspected used Node 26.13.1. Both modes require EXA_API_KEY. TOOLBOX_ENRICHMENT_MODE defaults to auto, which selects direct Exa summaries without TOOLBOX_AI_API_KEY and Mastra when that key is present. Set the mode to exa to force direct summaries, or mastra to require the gateway. TOOLBOX_AI_BASE_URL selects an OpenAI compatible chat endpoint and defaults to https://aigateway.inevitable.tech/v1. TOOLBOX_AI_MODEL is sent verbatim. It defaults to cx/gpt-6-luna and must identify a tool capable model available to your gateway account.

Metadata starts with the saved page. When the brief lacks a description, features or use cases, it checks a linked official page and, if needed, searches the same site with Exa for another official source. It prefers the source covering the most sections and keeps each brief tied to one evidence URL. Refreshes preserve existing sections when the new evidence is less complete. Browser notices are excluded from the evidence. Feedback searches the open web in English and Chinese and reads recent Issues and Discussions from the repository linked by the product. GitHub supplies the original author, creation date and body. The extractor excludes announcements and requests without observed behavior. Counts describe the retrieved sample, deduplicated by platform and author. Each community run reads up to twenty posts. A failed model call follows the existing job retry path. Selecting a mode does not enqueue products.

Run the offline backend suite with `node --test lib/server/*.test.mjs`.
