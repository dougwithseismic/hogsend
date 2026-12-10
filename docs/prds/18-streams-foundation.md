# PRD 18 — Multi-App Streams Foundation & Portfolio View

## Goal

Let one Hogsend instance collect events from 5–20+ web apps, sites, or services as first-class **Streams**, all flowing into a single unified People & Groups graph, with a **Portfolio Command Center** and a **Global Stream Switcher** in Hogsend Studio.

## Locked Decisions

1. **Additive schema (`0076`)**:
   - New `streams` table: `id` (uuid PK), `slug` (unique text, lowercase `[a-z0-9-]`), `name` (text), `description` (nullable text), `kind` (`"web" | "mobile" | "backend" | "webhook"`, default `"web"`), `origins` (`text[]`, normalized origin URLs e.g. `https://app.example.com`), `color` (text hex token for UI badges), `lastEventAt` (nullable timestamptz), `archivedAt` (nullable timestamptz), `createdAt`/`updatedAt`.
   - Nullable `streamId` (`uuid`) on `api_keys` (soft link — no cascade delete, nullable for global/universal keys) and `user_events` (partial index `WHERE stream_id IS NOT NULL`, plus composite `(stream_id, occurred_at)` partial index for fast portfolio rollups).
   - Existing rows keep `stream_id = NULL` with zero backfill needed; all existing routes and tests stay 100% backwards-compatible.
2. **Hot-path-safe resolution (PRD 09 invariant)**:
   - Stream resolution on `POST /v1/events` follows strict precedence:
     1. Explicit `stream` slug in body or `X-Hogsend-Stream` header (matched against an in-memory TTL-cached stream lookup — 0 extra DB round-trips on warm ingest).
     2. Authenticated API key's bound `streamId` (carried in the existing `apiKey` cache entry — 0 extra DB round-trips).
     3. Request `Origin` header matched against active streams' `origins` allowlist (cached in memory — enables one universal script across multiple domains).
     4. Fallback `null`.
   - Updating `streams.last_event_at` is throttled in memory (at most once per 60s per stream, fire-and-forget) so hot-path statement count does not increase.
3. **Global People & Groups, per-stream visibility**:
   - Contacts and Groups remain instance-wide. Passing `?streamId=<uuid>` to `/v1/admin/events`, `/v1/admin/metrics/overview`, `/v1/admin/contacts`, and `/v1/admin/groups` filters to activity/people/groups active in that stream.
   - Events and Contact timelines include resolved `stream` metadata (`{ id, slug, name, color } | null`) so Studio renders stream badges everywhere.
4. **Portfolio Command Center & Global Stream Switcher in Studio**:
   - Global `StreamProvider` context + sidebar Stream Switcher (`All Streams` vs any active stream, persisted in `localStorage` and reflected across Overview, Events, Contacts, Groups).
   - New `/streams` view ("Streams"): Portfolio health grid showing all streams side-by-side (24h events, 7d events, active contacts, live/quiet/waiting status dot), Create/Edit/Archive Stream drawer, one-click **Mint Stream Key** (`pk_` key pre-wired with the stream's `origins` and `streamId`), and copy-ready **Install Snippet** (`<script src=".../hogsend.js">` + `@hogsend/js` snippet).
   - Studio Demo Mode (`demo-mock.ts`) ships with a realistic 4-app Forgeline portfolio (*Marketing Site*, *Forgeline Web App*, *Docs & Changelog*, *Checkout & Billing*) so the interactive demo shows multi-stream portfolio monitoring immediately.

## Acceptance Criteria

- WHEN a migration runs from empty DB OR from migration `0075` with seeded data, the system SHALL apply `0076` cleanly and idempotently with zero errors.
- WHEN an operator creates a stream via `POST /v1/admin/streams` (with name, slug, kind, origins, color), the system SHALL persist it and allow minting a stream-bound publishable key via `POST /v1/admin/streams/:id/key`.
- WHEN an event is ingested via `POST /v1/events` using a stream-bound `pk_` key, an explicit `stream` slug, or a matching `Origin` header, the system SHALL stamp `user_events.stream_id` and update `streams.last_event_at` (throttled).
- WHEN `GET /v1/admin/streams/overview` is called, the system SHALL return portfolio-wide totals plus per-stream 24h events, 7d events, distinct active contacts, and health status (`live` < 1h, `quiet` < 7d, `idle` / `waiting`).
- WHEN `?streamId=<uuid>` is passed to `/v1/admin/events`, `/v1/admin/metrics/overview`, `/v1/admin/contacts`, or `/v1/admin/groups`, the system SHALL scope results to that stream while omitting `streamId` returns the full portfolio.
- WHEN an operator opens Studio `/streams`, the system SHALL display the portfolio pulse cards, allow creating/editing/archiving streams, minting a stream key, and copying the install snippet; switching streams in the sidebar SHALL filter Overview, Events, Contacts, and Groups immediately and display stream colour badges on event rows and contact timelines.

## Tasks

1. **DB Schema & Migration (`packages/db`)**: Add `streams` schema, `streamId` columns + partial indexes on `api_keys` and `user_events`, export from schema index, generate migration `0076` via `pnpm --filter @hogsend/db db:generate`.
2. **Engine Stream Service & Hot-Path Integration (`packages/engine`)**:
   - Create `lib/streams.ts` (CRUD, cached lookup by id/slug/origin, throttled `touchStreamLastEvent`, portfolio overview rollup).
   - Thread `streamId` through `middleware/api-key.ts`, `lib/ingestion.ts`, `routes/events/index.ts`, and `routes/admin/api-keys.ts`.
   - Add `routes/admin/streams.ts` and mount at `/v1/admin/streams` in `routes/admin/index.ts`.
   - Add optional `streamId` filter + stream badge hydration to `routes/admin/events.ts`, `routes/admin/metrics.ts`, `routes/admin/contacts.ts`, `routes/admin/groups.ts`, and `routes/admin/timeline.ts`.
3. **Studio Streams UI & Global Switcher (`packages/studio`)**:
   - Add `StreamContext` + `StreamSwitcher` in `Sidebar` / `AppShell`.
   - Add typed wrappers in `lib/admin-api.ts` + realistic multi-stream mock data in `lib/demo-mock.ts`.
   - Build `/streams` Portfolio Command Center (`views/streams-view.tsx`) with create/edit/archive drawer, key minting, and copy-paste snippet modal.
   - Wire global `selectedStreamId` into `OverviewView`, `EventsView`, `ContactsView`, `GroupsView`, and add Stream badges to `EventsView` + `ContactDetailDrawer` timeline.
4. **Tests & Verification**:
   - Unit + integration tests in `apps/api/src/__tests__/streams.test.ts` covering CRUD, key-bound ingest, origin-matched ingest, slug-matched ingest, portfolio overview, and stream-scoped filtering.
   - Studio tests + live browser verification on local Studio dev/demo server at 360px and 1440px.
   - Changeset + `CHANGELOG.md` entry + full CI gates (`pnpm lint`, `check-types`, `test`, `build`, `release-doctor`).

## Implementation Notes

- **Shipped (2026-12-07)**:
  - Migration `0076_concerned_radioactive_man.sql`: `streams` table (partial unique `slug` on live rows) + nullable `stream_id` with partial indexes on `api_keys` and `user_events`.
  - Engine: `packages/engine/src/lib/streams.ts` (60s TTL cache, 0 extra queries when untagged or key-bound, 60s-debounced `last_event_at` heartbeat, portfolio rollup), `routes/admin/streams.ts` (CRUD, `/overview`, `POST /:id/key`), stream resolution on `POST /v1/events`, `streamId` preservation on key rotation, and `streamId` filtering + `stream` badge hydration across events, timelines, metrics, contacts, and groups.
  - Studio: `StreamProvider` + `StreamSwitcher` in sidebar, `/streams` Portfolio Command Center with create/edit/archive drawer and snippet/key-minting dialog, Overview portfolio pulse cards, stream badges on Events + Contact timelines, stream selector in Debug Drawer, responsive mobile slide-over sidebar drawer (fixed 360px horizontal overflow across Studio), and 4-app Forgeline portfolio in static Demo Mode (`apps/docs/public/demo`).
- **Verification**:
  - `apps/api/src/__tests__/streams.test.ts` + 4 regression suites: 55/55 passing against real TimescaleDB.
  - `@hogsend/studio` unit tests: 24/24 passing.
  - `pnpm lint`, `pnpm release-doctor` (19/19), `turbo check-types`, `turbo build`, and `build:demo`: all green.
  - Live browser UX pass at 1440×900 and 360×800 (`0px` horizontal overflow).
