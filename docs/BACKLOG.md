# BACKLOG — Hogsend

Ordered queue. `[ ]` not started · `[~]` shipped up to a named seam · `[x]` done
(live for users end to end). Rules and ship rights: [DECISIONS.md](DECISIONS.md).
Market picture: [MARKET.md](MARKET.md). Earlier runs: [archive/](archive/).

## Wave 1 — make the quickstart solid, then make the engine fast and extensible

| # | PRD | Status | Depends | Scope |
|---|-----|--------|---------|-------|
| 06 | [Ship compiled engine type declarations](prds/06-engine-declarations.md) | `[x] live in 0.68.0 (#684); a fresh create-hogsend@0.68.0 app type-checks, tests and builds` | — | Fresh scaffold `check-types` OOMs today; ship `dist/*.d.ts` behind the `types` condition, keep runtime on `src`. Fixes #657. |
| 07 | [Fix the correctness bugs from the engine audit](prds/07-audit-correctness.md) | `[x] live in 0.68.0 (#686)` | — | Tracking re-ingest wrote the recipient address into `external_id`; bucket mass expiry overflowed the parameter limit; per-run DB pools; serial webhook reaper; un-timed plugin fetches. |
| 08 | Public changelog catch-up (0.45 → current) | `[x] live on hogsend.com/changelog through 0.68.0 (deployed 2026-11-22)` | — | Launch bar: hogsend.com/changelog stops at 0.44.0. One user-facing entry per minor, sourced from the package CHANGELOGs. |
| 09 | [Cut the database work on every event and every send](prds/09-ingest-hot-path.md) | `[x] part A merged #688 (warm ingest 17 → 10 statements, indexed preference read); part B merged #691 (send 6 → 5, pk_ and endpoint caches, one bucket read); live in 0.68.0` | 07 | Audit A1–A4, A6–A9, A11: preference-email index, orphan-adoption gate, event-condition index + `EXISTS`, `pk_` key cache, outbound endpoint cache. Measured statement counts before/after. |
| 10 | Rate-limit headers + key management | `[x] live in 0.68.0 (#689); Studio key rotation shipped in PRD 23` | — | Launch bar: `RateLimit-*` headers on public ingest; secret vs publishable keys and rotation documented and working end to end. |
| 11 | Landing first screen leads with the wedge | `[x] live on hogsend.com 2026-11-22 (#690; mobile LCP 3.8 s → 2.1 s, real throttling)` | — | Launch bar: who / outcome / why-us + one CTA from MARKET.md; Core Web Vitals green; no overflow 360–1440 px. |
| 12 | Resolver fast path + concurrent ingest hooks | `[x] merged #705 (2026-12-10; warm ingest 10 → ≤7 statements, 0 advisory locks)` | 09 | Audit B1/B2: lock-free warm resolve (re-probe under lock on any change), `Promise.allSettled` for independent post-store hooks. |
| 13 | Extensibility cleanup | `[x] live in 0.69.0 (5355692c)` | 12 | Audit B6/B7: one generic id-keyed registry (`id-registry.ts`), `lib/contacts/` split into 9 modules, `subject-tables.ts`, modularized container. |
| 14 | Refuse merging two identified users on a shared browser (#629) | `[x] merged #705 (2026-12-10)` | 12 | Implemented `allowMerge: "never-identified-pair"` and wired it into publishable browser sign-in/event routes (`PUT /v1/contacts`, `POST /v1/events`). |
| 15 | `hogsend simulate` | `[x] live in 0.68.0 (#692)` | — | Wedge: run a journey on a simulated clock and print the timeline (sends, waits, branches) for a PR comment. Builds on `@hogsend/testing`. |
| 16 | Exactly-once connector actions (#661) | `[x] live in 0.69.0 (connector_deliveries Layer-2 dedup)` | — | Layer-2 dedup for Telegram/Discord sends via `connector_deliveries` unique `(connector_id, dedupe_key)` index, matching email/SMS. |
| 17 | Deliverability panel | `[x] PR ready (2026-12-10)` | — | Bounce/complaint rates against the Gmail/Yahoo bulk-sender thresholds, in Studio (`/deliverability`), `GET /v1/admin/metrics/deliverability`, and `check-alerts`. |

## Wave 2 — Interactive Studio + Multi-App Streams & Cross-Site Identity (2026-12-07)

Lanes:
- **Foundation (critical path)**: PRD 18 (`streams` table + migration `0076`, stream-tagged ingest, `/v1/admin/streams`, Studio Stream Switcher & Portfolio view) — ships first so every interactive view is stream-aware.
- **Lane A (SDK & Cross-Site)**: PRD 19 (`@hogsend/js` cookie storage, cross-domain link decoration, universal snippet attributes, per-stream contact/group activity badges).
- **Lane B (People & Groups CRUD)**: PRD 20 (Contacts create/edit/delete/merge/CSV import + Groups write routes & Studio CRUD).
- **Lane C (No-Deploy Authoring)**: PRD 21 (DB-backed email templates + code override; DB-backed dynamic segments) → PRD 22 (Campaign composer + structured Blueprint Journey builder).
- **Lane D (Ops CRUD)**: PRD 23 (Webhooks, Alerts, Suppressions CRUD + API key rotation button completing PRD 10).

| # | PRD | Status | Depends | Scope |
|---|-----|--------|---------|-------|
| 18 | [Multi-app Streams foundation & Portfolio view](prds/18-streams-foundation.md) | `[x] merged #700 (2026-12-10, migration 0076)` | — | First-class `streams` table + `stream_id` on `user_events`/`api_keys`, hot-path-safe resolution, `/v1/admin/streams` CRUD + portfolio overview, Studio Stream Switcher + `/streams` Portfolio Command Center + stream badges + demo dataset. |
| 19 | Cross-site People & Group identification (`@hogsend/js`) | `[x] merged #702 (2026-12-10)` | 18 | First-party subdomain cookie adapter, opt-in cross-domain link decoration (`crossDomain`), universal `/hogsend.js` `data-*` attributes, and "Active across streams" pills on Contacts & Groups. |
| 20 | Interactive Contacts & Groups workbench | `[x] merged #703 (2026-12-10)` | 18 | Create/edit/delete/merge contacts + custom traits in Studio; admin write routes + Studio CRUD for Groups and group memberships. |
| 21 | Editable Templates (no-deploy copy) & Dynamic Segments | `[x] merged #704 (2026-12-10, migration 0077)` | 18 | DB-backed email templates (live preview, test send, optional override of code templates with `Code`/`Studio` badge) + DB-backed dynamic segments authored via `ConditionBuilder`. |
| 22 | Campaign Composer & Structured Blueprint Journey Builder | `[x] merged #704 (2026-12-10)` | 21 | Create/target/schedule single & multi-step campaigns in Studio; structured step editor for `journey_blueprints` with live `JourneyFlow` preview, validation, publish/disable, and promote-to-code. |
| 23 | Interactive Ops — Webhooks, Alerts, Suppressions & Key Rotation | `[x] merged #703 (2026-12-10)` | — | Studio CRUD views for Outbound Webhooks (with test fire + secret rotation), Alert Rules, Suppressions (add/remove/import), and API Key rotation button (closes PRD 10 seam). |

## Launch bar (API / developer tool)

- [ ] Quickstart works when copied and pasted: `pnpm dlx create-hogsend@latest` → install → `check-types` → build → boot → health 200 (PRD 06 for `check-types`). On 0.68.0 install, `check-types`, tests and build pass; boot → health not re-checked.
- [ ] The core job works end to end for a new user: scaffold → event in → journey enrolls → email rendered and sent through a provider (test mode) with tracking.
- [x] SDK for the main language: `@hogsend/js`, `@hogsend/react`, `@hogsend/client` (published).
- [x] Landing page (hogsend.com) answers who / outcome / why-us in the first screen with one CTA, and leads with the wedge from MARKET.md.
- [x] Pricing visible without signing up (`/pricing`).
- [x] Versioned public changelog current with npm (through 0.68.0, live 2026-11-22).
- [x] Docs findability basics: sitemap (237 URLs), robots, `llms.txt`.
- [x] Rate-limit headers on public ingest endpoints (published in 0.68.0).
- [x] Key management documented and working (secret vs publishable keys, rotation) (published in 0.68.0).
- [ ] Core Web Vitals green on the landing page.
- [ ] No horizontal overflow 360–1440 px on landing, pricing, docs home.
- n/a Status page — no hosted service is live (Cloud offline).
- n/a Payments / checkout — open-source engine; Cloud billing exists but Cloud is offline.

## Needs you

- **Production API and Cloud are offline.** `api.hogsend.com` and
  `cloud.hogsend.com` time out: the Railway project `Hogsend` has no
  `production` environment and the `hogsend-cloud` project no longer exists.
  If that teardown was deliberate, nothing to do (the docs site and npm are the
  live surfaces). If not, say so and I'll restore the dogfood API from the
  recipe (it adds Railway usage cost). Unblocks: the dogfood journeys and Cloud.

## Parking lot

- **Wave 2 (from the engine audit, 2026-11-21):** one tracked-send pipeline
  for every channel (C1, makes push/WhatsApp cheap); container broken into
  subsystem modules with no module-level singletons (C2); batched campaign
  send with a resumable wave cursor and render-once (B3/C3); batch-path SQL
  (B4); batched targeting estimates + a shared `paginated()` helper (B5);
  backpressure on the tracking routes (B8); a published throughput benchmark.

- Stale open PRs from July (#602, #614, #627): rebase or close.
