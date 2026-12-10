# Changelog

All user-visible changes to Hogsend, newest first.

## 2026-12-10

### Deliverability Panel (Gmail/Yahoo Thresholds), CSV Contact Import & Mobile Ops Polish (PRD 17) · New
- Added a dedicated **Deliverability** panel in Studio (`/deliverability`) powered by `GET /v1/admin/metrics/deliverability` tracking bounce and spam-complaint rates against Gmail/Yahoo bulk-sender thresholds (`<0.10%` target / `0.30%` complaint ceiling; `<2.0%` warning / `5.0%` bounce ceiling), 7d/30d daily trends, and per-template risk breakdowns.
- `check-alerts` now automatically surfaces Gmail/Yahoo bulk-sender threshold warnings and critical alerts via `surfaceDeliverabilityAlerts`, even before custom alert rules are configured.
- Added **CSV & JSON Contact Import** directly in Studio (`Contacts → Import CSV`) with file upload/paste, live row preview, and background import job status polling.
- Upgraded `/webhooks` and `/alerts` to stacked mobile cards on narrow screens (`<768px`) so status toggles, test fire, secret rotation, edit, and delete controls are reachable without horizontal table scrolling.
- Try it: Studio → Deliverability (`/deliverability`), Contacts → Import CSV, or https://hogsend.com/demo/deliverability.

### Lock-free warm identity resolve, concurrent ingest hooks & shared-browser protection (PRDs 12 & 14) · Improved
- Cut warm-ingest database work from 10 to ≤7 statements (65% down from 17) by adding a lock-free alias-first warm resolve fast path with optimistic concurrency fallback — eliminating `BEGIN`, `pg_advisory_xact_lock`, and `COMMIT` on returning traffic.
- Run independent post-store ingest hooks (blueprints, referrals/conversions, funnels, and buckets) concurrently via `Promise.allSettled` while preserving per-hook error isolation.
- Implemented `ResolvePolicy.allowMerge: "never-identified-pair"` (#629) and enabled it on token-proven browser identify/event routes (`PUT /v1/contacts`, `POST /v1/events`) so two signed-in people sharing a computer without calling `reset()` are never silently merged into one contact.

### No-Deploy Email Templates, Dynamic Segments, Campaign Composer & Journey Builder (PRDs 21 & 22) · New
- Author, preview, and test-send DB-backed email templates right from Studio (`/templates`) with safe `{{variable}}` interpolation, or override any code-authored template in-place with one-click revert back to code (`Code` / `Studio` / `Studio Override` badges).
- Build dynamic audience segments (`/buckets`) using the visual `ConditionBuilder` with live estimated contact counts and member previews, alongside code-defined buckets.
- Compose and send or schedule campaigns from Studio (`/campaigns`) with live template previews and audience picking across lists and buckets (`POST /v1/admin/campaigns`).
- Build and edit lifecycle journey blueprints visually (`/journeys/blueprints/new`) with a structured step editor, live React Flow graph preview, real-time validation (`/v1/admin/blueprints/validate`), and publish/disable/promote-to-code controls.
- Try it: Studio → Templates, Buckets & Segments, Campaigns, Journeys → New blueprint, or the live interactive demo at `https://hogsend.com/demo`.

### Interactive Contacts, Groups & Ops Workbench in Studio (PRDs 20 & 23) · New
- Create, edit, merge, and delete contacts right from Studio, including custom JSON properties and identity conflict previews.
- Create, edit, and delete Groups (`company`, `workspace`, `team`, etc.) and add or remove contact members with roles directly in Studio, backed by new `/v1/admin/groups` write APIs.
- Manage Outbound Webhooks end to end in Studio (`/webhooks`) with a 35-event picker, test-fire button, enable/disable toggle, and one-time signing secret rotation.
- Configure Alert Rules and inspect Alert History (`/alerts`), add or CSV-import Suppressions (`/suppressions`), and rotate API keys with configurable grace periods right in Settings (`/settings`).
- Try it: Studio → Contacts, Groups, Webhooks (`/webhooks`), Alerts (`/alerts`), Suppressions, or Settings.

### Cross-site identity & universal stream tagging in `@hogsend/js` (PRD 19) · New
- Share anonymous and identified sessions across subdomains (`*.yourdomain.com`) with first-party cookie storage (`cookieDomain` / `data-cookie-domain`).
- Stitch visitors seamlessly across sibling root domains (`siteA.com` → `siteB.com`) with opt-in cross-domain link decoration (`crossDomain` / `data-cross-domain`), automatically stripping `?hs_aid=` on arrival and never overwriting an already-identified user.
- Tag events with a specific Stream right from the drop-in `<script src="/hogsend.js" data-stream="...">` tag or `createHogsend({ stream })`.
- Try it: Studio → Streams → Snippet, or `createHogsend({ cookieDomain, crossDomain, stream })`.

## 2026-12-07

### Connect multiple apps into one portfolio with Streams (PRD 18) · New
- Connect 5–20+ web apps, sites, mobile apps, or backend services as first-class Streams, all flowing into one unified People & Groups graph.
- Monitor every connected platform side by side from the new Streams Portfolio view with 24-hour/7-day event counts, active people counts, and live heartbeat indicators.
- Switch between "All streams" and any individual app from the sidebar Stream Switcher to filter Overview, Events, Contacts, and Groups instantly, with colour-coded stream badges on Events and Contact timelines.
- Mint origin-locked browser keys (`pk_`) or server keys (`hsk_`) per stream and copy the ready-to-paste HTML or `@hogsend/js` install snippet in one click.
- Try it: Studio → Streams (`/streams`) or the Stream Switcher in the sidebar.
