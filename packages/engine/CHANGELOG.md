# @hogsend/engine

## 0.70.0

### Minor Changes

- 0927b25: Add lock-free warm contact resolution (cutting warm ingest from 10 to ≤7 statements with zero advisory locks), run independent post-store ingest hooks concurrently via `Promise.allSettled`, and implement `ResolvePolicy.allowMerge: "never-identified-pair"` (#629) to prevent shared-browser contact merges on token-proven browser identify/event routes.
- f8fa5bc: Add the Deliverability panel (`GET /v1/admin/metrics/deliverability`, Studio `/deliverability`, and `surfaceDeliverabilityAlerts` in `check-alerts`) tracking Gmail/Yahoo bulk-sender bounce & complaint thresholds, plus CSV/JSON contact import in Studio (`Contacts → Import CSV`) and responsive mobile card layouts on `/webhooks` and `/alerts`.
- 20691d2: Add first-class Multi-App Streams (`streams` table, migration `0076`), hot-path-safe stream attribution on event ingest (explicit slug, stream-bound key, or universal Origin routing), `/v1/admin/streams` CRUD + portfolio pulse overview, and the Studio Global Stream Switcher & Portfolio Command Center (`/streams`) with stream badges across Events and Contact timelines plus a responsive mobile Studio sidebar drawer.
- aa916e5: Add first-party cookie storage (`createCookieStorage` / `cookieDomain`), opt-in cross-domain link decoration (`crossDomain` / `?hs_aid=` with identified-session protection), `stream` event tagging, and `data-stream`/`data-cookie-domain`/`data-cross-domain`/`data-api-url` drop-in snippet attributes in `@hogsend/js`.
- c7222e6: Add interactive Contacts & Groups CRUD/merge/membership workbench (with new `/v1/admin/groups` write routes) and interactive Ops views in Hogsend Studio: Outbound Webhooks CRUD/test/secret rotation, Alert Rules CRUD & history, Suppressions add/CSV import, and API key rotation with grace period.
- 6fab572: Add DB-backed editable email templates with code-template override/revert, DB-backed dynamic segments with visual `ConditionBuilder` & member preview (migration `0077_true_jubilee`), `POST /v1/admin/campaigns` + Studio Campaign Composer, and the Structured Journey Blueprint Builder with live `JourneyFlow` preview and graph validation.

### Patch Changes

- Updated dependencies [0927b25]
- Updated dependencies [f8fa5bc]
- Updated dependencies [20691d2]
- Updated dependencies [aa916e5]
- Updated dependencies [c7222e6]
- Updated dependencies [6fab572]
  - @hogsend/attribution@0.70.0
  - @hogsend/core@0.70.0
  - @hogsend/db@0.70.0
  - @hogsend/email@0.70.0
  - @hogsend/plugin-posthog@0.70.0
  - @hogsend/plugin-resend@0.70.0
  - @hogsend/sms@0.70.0

## 0.69.0

### Minor Changes

- e9375e2: - Relicensed the repository, `@hogsend/studio`, and `@hogsend/testing` from ELv2 to MIT.
  - Modularized `@hogsend/engine` (`lib/contacts/` identity resolution/merge pipeline, `container/` subsystem builders, and shared `IdRegistry<T>` base class).
  - Added optional Redis fallback (`isRedisConfigured()`, `createInMemorySecondaryStorage()`) and single-process embedded worker mode (`HOGSEND_EMBEDDED_WORKER=true`).
  - Added zero-backend interactive Forgeline Studio demo mode (`VITE_HOGSEND_DEMO=true` / `build:demo`) and fixed Studio documentation links.
  - Added unit test suites for `@hogsend/client`, `@hogsend/react`, and `@hogsend/studio`.

### Patch Changes

- Updated dependencies [e9375e2]
  - @hogsend/attribution@0.69.0
  - @hogsend/core@0.69.0
  - @hogsend/db@0.69.0
  - @hogsend/email@0.69.0
  - @hogsend/plugin-posthog@0.69.0
  - @hogsend/plugin-resend@0.69.0
  - @hogsend/sms@0.69.0

## 0.68.0

### Minor Changes

- 9e41430: The browser-reachable ingest routes (`/v1/events`, `/v1/lists`, `/v1/feed`, `/v1/flags`, the `/v1/contacts` upsert, `/v1/contacts/me`, `/v1/accounts/me`, `/v1/accounts/link-url`, `/v1/referrals/me`) are now rate-limited after auth and scope: 3000 requests per minute per secret key, and 1000 per minute per publishable key per client IP, so one visitor cannot spend a site's shared `pk_` budget. Configure with the new optional `INGEST_RATE_LIMIT_MAX`, `INGEST_PUBLIC_RATE_LIMIT_MAX` and `INGEST_RATE_LIMIT_WINDOW_MS`; the `/v1/emails` budget (still 30/min) is now configurable with `EMAIL_RATE_LIMIT_MAX`. Requests that fail auth spend no budget.

  Every rate-limited response (admin, emails, ingest) now carries `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds until the window frees a slot, read from the oldest request in it) and `RateLimit-Policy` (`<limit>;w=<seconds>`) alongside the existing `X-RateLimit-*` pair, and `Retry-After` on a `429` now reports the real wait instead of the full window. CORS exposes these headers, so browser code can read them. A request matched by two overlapping guards is counted once.

  New `POST /v1/admin/api-keys/:id/rotate` mints a replacement key with the same name, scopes, key class and Origin allowlist, and expires the old key after a grace period (`gracePeriodSeconds`, default 24 hours, `0` to retire it at once). Revoking or rotating a key now evicts it from the auth cache on the instance that handled the request, so it is refused there immediately.

### Patch Changes

- e786d31: The engine now ships compiled type declarations (`dist/**/*.d.ts`) and points its `types` export condition at them, so a consumer's `tsc` reads the engine's public types instead of re-type-checking its ~87k lines of implementation source. A freshly scaffolded app's `pnpm check-types` previously ran out of memory (4 GB heap) inside `@hogsend/engine`; it now type-checks only the app's own code. Runtime resolution is unchanged (the `default` condition still points at `src/`, bundled by tsup `noExternal`), and inside this monorepo the `@hogsend/source` condition keeps editors and `tsc` on live source.
- d977e1d: Ingesting an event for a known contact now takes 10 database statements instead of 17. Before, every identity resolve ran eight statements to adopt contactless history under the contact's key, even when there was none, and two of them read the contact's whole event and send history. It now runs one indexed check first and skips the eight when nothing is waiting to be adopted. Adoption itself is unchanged.

  Bucket and flag `event` conditions now answer `exists`/`not_exists` with an `EXISTS` check and stop counting a `count` comparison once the answer is settled, instead of counting every matching event. `ctx.history.hasEvent` still returns the exact count.

  Migration `0075` adds five indexes: `email_preferences(email)`, which turns the preference check on every tracked send from a sequential scan into an index lookup; `email_preferences(lower(email))` for the campaign suppression checks; partial `user_events(user_id)` and `email_sends(user_id)` indexes over contactless rows for the adoption check; and a partial `user_events(contact_id, event, occurred_at)` index for `event` conditions. It uses `CREATE INDEX IF NOT EXISTS`, so on a large database you can build the indexes online before you deploy, and the migration will skip them:

  ```sql
  CREATE INDEX CONCURRENTLY IF NOT EXISTS user_events_orphan_user_id_idx ON user_events (user_id) WHERE contact_id IS NULL;
  CREATE INDEX CONCURRENTLY IF NOT EXISTS user_events_contact_event_occurred_idx ON user_events (contact_id, event, occurred_at) WHERE contact_id IS NOT NULL;
  CREATE INDEX CONCURRENTLY IF NOT EXISTS email_sends_orphan_user_id_idx ON email_sends (user_id) WHERE contact_id IS NULL;
  CREATE INDEX CONCURRENTLY IF NOT EXISTS email_preferences_email_idx ON email_preferences (email);
  CREATE INDEX CONCURRENTLY IF NOT EXISTS email_preferences_lower_email_idx ON email_preferences (lower(email));
  ```

  A `CONCURRENTLY` build that fails leaves an invalid index; drop it and retry.

- 497b148: Less database work per event, per send and per browser request:
  - Outbound webhook emits read the list of enabled endpoints from a 30-second in-process cache instead of querying `webhook_endpoints` on every event. The admin webhook routes and the PostHog destination seed clear it on the instance that made the change; another API instance or the worker picks the change up within 30 seconds. Inside that window a disabled or deleted endpoint is never delivered to, and neither is an event the endpoint was just unsubscribed from: delivery re-reads the endpoint and discards those rows (reason `event_unsubscribed` for the last case). An endpoint deleted on another instance does not cost the other endpoints their delivery; the emit re-reads and retries without it. Set `OUTBOUND_ENDPOINT_CACHE_TTL_MS` to change the window, or `0` to turn the cache off.
  - Publishable (`pk_`) keys authenticate from the same 60-second cache as secret keys, and their `lastUsedAt` is written at most every 5 minutes instead of on every request. As with secret keys, a revoked or rotated publishable key stops working on other instances within a minute.
  - Bucket checks read every candidate membership in one query instead of one per bucket, reuse the contact id the ingest already resolved, and rewrite a stable member's `last_evaluated_at` at most once a minute.
  - Exit checks select only the columns they use and write their journey log rows in one insert.
  - Campaign sends pass the recipient's contact id to the mailer, which skips its contact lookup. `emailService.send()` accepts an optional `contactId` for callers that read the contact in the same unit of work.

- d977e1d: The Studio targeting estimate no longer reports fewer matching contacts than it actually found in its sample when contacts are deleted while it runs.
- 184a319: Opens and clicks on a journeyless email no longer write the recipient's address into the contact's `external_id`. The tracking re-ingest now keys on the send's recorded `user_id` (or the enrollment's), and falls back to the address as an email key. Bucket max-dwell expiry leaves members in chunks of 500, so a mass expiry no longer throws on every reconcile tick. Workflow tasks share the process database pool instead of opening a new one per run. The outbound-webhook reaper enqueues re-drives instead of awaiting each delivery.
- Updated dependencies [e786d31]
- Updated dependencies [d977e1d]
  - @hogsend/attribution@0.68.0
  - @hogsend/core@0.68.0
  - @hogsend/db@0.68.0
  - @hogsend/email@0.68.0
  - @hogsend/plugin-posthog@0.68.0
  - @hogsend/plugin-resend@0.68.0
  - @hogsend/sms@0.68.0

## 0.67.0

### Minor Changes

- 73e44a3: Referrals: `defineReferral()` turns a shared link into a referrer -> referee edge the engine already owns. New `shared` link type (`links.owner_contact_id`, `links.referral_id`), `referral_touches` edge log (migrations 0073, 0074), lifecycle touch -> bind -> qualify -> convert with `before*` vetoes and `referral.*` events on the bus and the outbound catalog. Attribution model, window, depth and level weights are parameters of `GET /v1/referrals/report`, never program config. Adds `/v1/referrals/{touch,import,tree/:contactId,me}`, the `referrals` scope, `getReferralLink()`, `@hogsend/client` `referrals.*`, `@hogsend/js` `referral.link()`, `@hogsend/react` `useReferralLink()`, MCP `get_referral_report`/`get_referral_tree`, and observe-only Studio views. No payouts.
- ccc521f: Browser-readable contact traits. `createHogsendClient({ contacts: { publicProperties, exposeEmail } })` is an operator allowlist of exact `contacts.properties` keys (default `[]` / `false`, so an existing deploy exposes nothing), and `GET /v1/contacts/me` returns that projection for the recipient resolved server-side through the same identity boundary as `GET /v1/flags` and the in-app feed. A request-supplied contact key is never honored; no contact or an empty allowlist answers `200 { identified: false, traits: {} }` rather than `404`.

  `@hogsend/js` gains a reactive `contact` slice with `hogsend.getContact()` / `hogsend.getTrait(key)`, refreshed on init, on identity change, and after `identify()` resolves, and cleared on `reset()`. `@hogsend/react` gains `useContact()` and `useTrait(key)`. `@hogsend/core` adds the zero-dependency `@hogsend/core/contact-traits` subpath with the augmentable `ContactTraitsMap` for typed keys and narrowed values.

### Patch Changes

- Updated dependencies [8a09968]
- Updated dependencies [73e44a3]
- Updated dependencies [ccc521f]
  - @hogsend/attribution@0.67.0
  - @hogsend/email@0.67.0
  - @hogsend/plugin-posthog@0.67.0
  - @hogsend/plugin-resend@0.67.0
  - @hogsend/sms@0.67.0
  - @hogsend/core@0.67.0
  - @hogsend/db@0.67.0

## 0.66.0

### Minor Changes

- df68b0e: Drop-in `<script>` build of the browser SDK. `@hogsend/js` now ships `dist/hogsend.js`, a self-booting IIFE that reads `data-key`/`data-host`/`data-user-id`/`data-user-token`/`data-pageview` off its script tag, replays a `window.hogsend._q` stub queue, assigns `window.hogsend`, and fires `hogsend:ready`. The engine serves it first-party at `GET /hogsend.js` with a content-hash ETag, `max-age=300, stale-while-revalidate=86400`, and `Cross-Origin-Resource-Policy: cross-origin` (best-effort: 404 when `@hogsend/js` is not installed, override with `HOGSEND_JS_PATH`). New scaffolds depend on `@hogsend/js` so the route works out of the box. The drop-in also carries `data-datalayer="push"` / `data-datalayer-watch` (GTM bridge), `data-connect`, and a `hogsend.ui` namespace with vanilla `banner()` / `toasts()` renderers (also importable as `@hogsend/js/ui`).
- 33027ab: The contact resolver's merge fold can now opt out of the journey plane. A merge that drops a live linked account re-ingests `account.unlinked` so a journey can trigger on it — correct for an organic resolve, but a bulk import folds many rows at once and would fan out one enrolment per merged row that dropped a live link.

  `ResolveContactOptions` gains `enrollJourneys` (default `true`, so organic ingest is unchanged); the built-in contact importer passes `false`. The gate suppresses only the journey plane — the outbound `account.unlinked` webhook still fires on both paths, so a subscriber's mirror converges whether the change arrived by import or by live traffic. Mirrors the `POST /v1/accounts/import` route's own `enrollJourneys` default-off.

### Patch Changes

- Updated dependencies [15533c3]
  - @hogsend/attribution@0.66.0
  - @hogsend/core@0.66.0
  - @hogsend/db@0.66.0
  - @hogsend/email@0.66.0
  - @hogsend/plugin-posthog@0.66.0
  - @hogsend/plugin-resend@0.66.0
  - @hogsend/sms@0.66.0

## 0.65.0

### Minor Changes

- bc1e9d6: Account link container wiring. `createHogsendClient` gains an `accountLinks: { providers, hooks, allowedOrigins }` option group, and the client exposes three new fields: `accountLinkProviders` (an `AccountLinkProviderRegistry` keyed by `meta.id`, last-writer-wins, consumer providers merged after env presets), `accountLinkHooks` (the consumer's `AccountLinkHooks`, held verbatim — invoked only by the callback route and the link store, never by the container), and `accountLinkAllowedOrigins` (the parsed origin allowlist). Additive: a deploy with no account linking boots unchanged and stays silent.

  Unlike email/SMS/analytics there is no single active account-link provider — the player picks one per link and the routes resolve by the `:provider` path param — so there is no `ACCOUNT_LINK_PROVIDER` env and no "not registered" boot throw. A provider whose credentials are missing is ABSENT from the registry, never present-but-disabled.

  `parseAllowedOrigins` (exported) parses the ONE allowlist governing both `returnTo` and the `postMessage` targetOrigin, from the `ACCOUNT_LINK_ALLOWED_ORIGINS` csv concatenated env-first with `accountLinks.allowedOrigins`. It FAILS LOUD: a path, a bare `*`, a wildcard host, or any entry whose `new URL(entry).origin` does not round-trip throws at boot naming the offending entry — an allowlist entry is a security control, and a silently dropped one is a link button that spins to a timeout while the link has committed server-side. Registered providers with an empty allowlist warn once at boot.

  New env vars, all optional: `ACCOUNT_LINK_TWITCH_CLIENT_ID` / `ACCOUNT_LINK_TWITCH_CLIENT_SECRET` (the Twitch OAuth pair), `STEAM_WEB_API_KEY` (profile pull + playtime sync only — Steam login is OpenID 2.0 and registers without it), `ACCOUNT_LINK_ALLOWED_ORIGINS`, and `ACCOUNT_LINK_STATE_TTL_SECONDS` (default 900). The engine also re-exports the `@hogsend/core` provider contract (`defineAccountLink`, `AccountLinkProvider`, `AccountLinkHooks`, …) and the new `AccountLinkProviderRegistry`.

- a537c4c: The account-link data plane: `/v1/accounts/*`, plus the `accounts` API-key scope. This is the surface a customer reconciles against, and the surface that removes their need for a backend endpoint before they can drop in a link button.

  Secret key + `accounts` scope: `GET /v1/accounts` (live links by `contactId` / `email` / `provider`, newest first, `limit` default 50 max 200), `GET /v1/accounts/{provider}/{providerUserId}` (reverse lookup — who owns this platform account right now; an unlinked pair is history, not a live owner, and 404s), `DELETE` on the same path (the operator unlink, `reason: "api"`), `POST /v1/accounts/import` and `POST /v1/accounts/mint-link`. `accounts` is ORTHOGONAL, exactly like `ingest`: an explicit grant or `full-admin` satisfies it, so there is no `SCOPE_HIERARCHY` edit and no migration (`api_keys.scopes` is a jsonb string array). The admin key-create enum accepts it.

  Browser-reachable, `userToken`-gated: `GET /v1/accounts/me`, `POST /v1/accounts/me/revoke` and `POST /v1/accounts/link-url`. `link-url` is the DX unlock — the customer's browser calls it directly with a token their own server minted, so they ship no backend endpoint. `me/revoke` is the PRIMARY player unlink: the publisher's site already knows the signed-in player, so the in-app path needs no email, no hosted page and no token in a URL (the hosted manage page is the fallback for a player with no session; the secret `DELETE` is a server call a player cannot make).

  `POST /v1/accounts/import` is INSERT-ONLY and that is structural, not a policy check: it passes `allowDisplaceLiveOwner: false` and pins `onConflict: "reject"`, so the store refuses inside its advisory-locked transaction. A pair that already has a live owner is reported under `conflicts` with the existing row left untouched — same contact, same version, same `linkedAt`, no new version allocated — because only a completed hosted callback may move a link. A `multiple: false` provider whose author chose `onConflict: "replace"` does not become an import-time takeover primitive. A referenced contact that does not exist is a conflict, never a minted contact. Partial success: a conflicting batch still applies its clean rows and returns both counts. `linkAccount` gains an optional `linkedAt`, used only on the INSERT, so an import preserves the customer's historical timestamp.

  `GET /v1/accounts/me` NEVER CONFIRMS EXISTENCE. It returns four display keys (`provider`, `username`, `avatarUrl`, `linkedAt`) built as a fresh object literal — never a spread of the row, which is how `providerUserId` leaks the day someone adds a column — and an absent, malformed, expired, forged or unknown-user token returns `200 { "accounts": [] }`, byte-identical to a real user with no links. `POST /v1/accounts/me/revoke` is non-confirming the same way (`200 { "revoked": 0 }`), and passes `expectContactId` on every per-row unlink so a hosted callback relinking the pair mid-revoke cannot have the new owner's just-proven link destroyed by the old owner's revoke.

  `version` is a Postgres `bigint` serialized as a decimal STRING at every boundary. Nothing on this plane parses it: a value above `Number.MAX_SAFE_INTEGER` rounded through float64 breaks the consumer's `incoming.version > stored.version` guard invisibly, which is the exact case the guard exists for.

  Route guards on `/v1/accounts/*` BRANCH, they never stack, and every guarded path is enumerated explicitly. Hono runs every matching `use` and `app.route("/v1", v1)` flattens middleware, so a blanket `/accounts/*` guard also matches the bare `/accounts` path and every literal sibling, and a guard on the two-segment `/{provider}/{providerUserId}` pattern also fires on `/accounts/me/revoke` and on the hosted flow's `/start` and `/callback` — which carry no `Authorization` header by construction. Both mistakes fail CLOSED and silently (401 with no key, 403 with a `pk_` one), so the tests that pin this assert NEITHER 401 NOR 403, and both broken forms were run by hand to confirm they fail.

  `serializeLinkedAccount` / `serializePublicLinkedAccount` and their schemas are exported, so an SDK types against the same declarations the routes answer with. `emitOutbound` for `account.linked` / `account.unlinked` now lives in one shared module used by both the hosted callback and the data plane, so a `replacedSingleton` ending (which the `linked` arm carries too, not only `relinked`) cannot be announced by one site and dropped by another.

- b1223b8: The hosted account-link flow: `GET /v1/accounts/:provider/start` and `GET /v1/accounts/:provider/callback`. `/start` resolves the binding, mints the one-attempt signed state and PKCE material, and 302s to the provider's authorize URL, writing nothing. `/callback` verifies the state before dispatching, burns its nonce single-use, consumes the PKCE verifier, takes the provider's proof, runs the `beforeLink` veto, resolves the contact, and hands an already-resolved `contactId` to the link store. Both routes are UNAUTHENTICATED by construction — public browser redirect targets that self-authenticate through the signed state and the provider's own proof of control — so no api-key guard may be registered on the two-segment `/accounts/:provider/:providerUserId` pattern, which Hono also matches against `/start` and `/callback`.

  `ConnectorStateIntent` gains `purpose: "account_link"` with `providerId` / `anonymousId` / `returnTo`, and `connectorId` becomes optional. Source-compatible for every existing caller (a widened union plus new optional fields), but it is a public type change: code reading `intent.connectorId` now gets `string | undefined`. `providerId` is a NEW field rather than a reuse of `connectorId`, because one secret signs every state in the process and two fields cannot be confused even by an id collision. The connector OAuth callback now states its purpose allowlist explicitly instead of rejecting a cross-surface state only incidentally.

  `mintAccountLinkUrl` (exported) returns an ENGINE-origin `<API_PUBLIC_URL>/v1/accounts/<provider>/start?t=<signed state>` URL and never a provider authorize URL — the embed SDK derives its `postMessage` expected origin from it. `isAllowedReturnTo` is exported alongside `parseAllowedOrigins`; a `returnTo` is allowlist-checked at mint AND re-checked at redirect, because the allowlist can be edited while a signed state is in flight.

  Security posture, all mutation-tested. A COLD link (bound to a browser anonymous key) resolves its contact with an explicitly clamped `policy: { create: "on-miss", allowMerge: "anonymous-only", trustedKinds: ["anonymous"] }` and treats a `PublishableAnonymousMergeError` as a hard refusal — the default policy would fill in a link onto whatever contact owns that anon alias, including an identified victim's, and `anonymous_id` arrives on an unauthenticated URL. Only a completed WARM callback passes `allowDisplaceLiveOwner: true`, so a cold link can never take a platform account off its current owner. `beforeLink` is fail-closed (a throw, a 5s timeout and `{ allow: false }` all reject), runs strictly before any write, and is the only hook this route invokes — `afterLink`/`afterUnlink` keep their single invoker, the store. The contact resolve runs strictly after the veto and outside the store's transaction, since `resolveOrCreateContact` takes its own advisory locks.

  Unlike the connector callback, which degrades to TTL-only validity without Redis, `/v1/accounts/*` FAILS CLOSED: no Redis means 503, and the nonce burn refuses rather than waving a replay through. A replayed account-link callback can move a link between contacts, and PKCE verifier custody lives in Redis regardless. The container warns once at boot when providers are registered without `REDIS_URL`. Both surfaces are IP-throttled (20 per 15 minutes) and the warm mint additionally per contact.

  A cold `/start` with no `anonymous_id` MINTS one and sets it as a first-party `hs_anon_id` cookie rather than answering 400: Steam yields no email ever and `IdentityKind` is not widened, so the browser key is the only thing a cold Steam link can key a contact on.

- dc6619c: Account link events reach the journey plane: `defineJourney({ trigger: { event: "account.linked" } })` now fires, as do `account.unlinked` and `account.link_failed`. All event properties are scalars, but the three events carry DIFFERENT sets: `account.linked` has `state`/`provider`/`providerUserId`/`username`/`method`/`relink`/`version`, `account.unlinked` has `state`/`provider`/`providerUserId`/`reason`/`version`, and `account.link_failed` has only `provider`/`reason`. `version` stays a decimal string — compare it with `BigInt()`.

  `POST /v1/accounts/import` does NOT enroll journeys unless you pass `enrollJourneys: true`, so a backfill cannot run a welcome journey once per imported row; the outbound webhook fires either way.

  Also fixes a fail-open case in `collidesWithIdentified`: a contact keyed on its row uuid (neither `external_id` nor `anonymous_id` set) was invisible to the guard, so unauthenticated surfaces that accept an `anonymous_id` could file events under that person's canonical key.

  This is a second plane beside the outbound webhook, not a replacement: the journey plane runs journeys inside Hogsend, the outbound spine ships state to your subscriber, and every link event reaches both. A failed link never creates a contact.

- a7d1576: Add `account.linked`, `account.unlinked` and `account.link_failed` to the outbound webhook catalog.

  The catalog is public surface on all three packages, so all three version together. `WEBHOOK_EVENT_TYPES` (`@hogsend/engine`) is the single source of truth; the CLI's tuple and the client's `OutboundEventType` union are hand-maintained copies that cannot import the engine, and a drift test asserts all three stay in exact set agreement. Shipping the engine without the other two would publish an engine that emits three events the CLI cannot subscribe to and the client cannot type — the precise drift that test exists to prevent, escaping through the release instead of the code.

  The two state events carry FULL CURRENT STATE rather than a delta: `{ state, provider, providerUserId, contactId, userId, email, version, at }`, plus `username`/`method`/`relink` on `account.linked` and `reason` on `account.unlinked`. A subscriber upserts on `(provider, providerUserId)` and applies only when `incoming.version > stored.version`, which makes duplicate, out-of-order and late deliveries all no-ops. `version` is a Postgres `bigint` serialized as a decimal STRING — compare it with `BigInt()` or a numeric column, never `parseInt`, because a value above `Number.MAX_SAFE_INTEGER` rounded through float64 breaks that guard invisibly.

  `account.link_failed` carries no `version`, no `state` and no dedupe key: nothing mutated, so there is no current state to report and nothing to compare. Two genuine failures are two genuine facts, and suppressing the second would hide a brute-force pattern. It never mints a contact.

  All three are emitted from the intent layer only — the hosted callback and the data plane — never from the ingest path, mirroring the `group.*` rule. The store returns mutation facts and emits nothing; two guards pin that, one scanning for the emit symbols and one pinning the store's runtime import list, so a future emit surface under a name nobody has invented yet still has to import its way past them.

- 5f1127c: Add the account link store, the one writer of `linked_accounts`.

  Every mutation runs in a single transaction that takes every advisory lock it
  will need, sorted, as its first statement, so two players swapping platform
  accounts cannot deadlock. Versions are monotonic per platform account across
  live and unlinked rows, computed in SQL inside that lock, and cross every
  boundary as strings because the value exceeds the JS safe integer range. A
  relink burns two versions with the displaced row strictly below the new one, so
  a consumer applying `incoming.version > stored.version` discards a late unlink
  instead of recording the wrong owner. `afterLink` and `afterUnlink` are invoked
  here and nowhere else, post-commit and fail-open.

- f382009: Built-in account-link providers: `steamAccountLink` (OpenID 2.0, registered from env unconditionally — `STEAM_WEB_API_KEY` optionally adds the profile pull and playtime sync) and `twitchAccountLink` (OAuth2 + PKCE, registered when both `ACCOUNT_LINK_TWITCH_CLIENT_ID` and `ACCOUNT_LINK_TWITCH_CLIENT_SECRET` are set). Env presets merge into the container's account-link registry ahead of consumer-supplied providers.

### Patch Changes

- 531529a: Contact merge carries `linked_accounts` with it, and contact deletion takes
  them away.

  A merge soft-deletes the loser, so the FK cascade never fires and a player's
  proven platform link was silently stranded on a dead row. The merge now folds
  `linked_accounts` like every other contact-scoped table: everything repoints to
  the survivor, and when both contacts hold a live singleton link for the same
  provider the survivor's row wins while the loser's is soft-unlinked with reason
  `relinked` at that pair's own next version — never a blind repoint, which would
  raise 23505 on the singleton partial-unique index and abort an ordinary
  identify call.

  Both deletion entry points (`softDeleteContact` and the admin delete route) now
  soft-unlink every live link inside their existing transactions via the store's
  new `unlinkAccountsForContactInTx`, hard-delete the token blobs, and — on
  erasure — null the personal display fields while preserving the version
  sequence. Without this a live row outlives its owner forever and an erased
  player can never relink their own account under `onConflict: "reject"`.

  Additive result fields: the resolver's merge results carry `linkUnlinks`
  (`MergedLinkUnlink[]`) and `softDeleteContact` returns `linkUnlinks`
  (`ContactUnlinkFact[]`), the facts the outbound `account.unlinked` emits are
  built from post-commit.

- Updated dependencies [2ab4693]
- Updated dependencies [0a92abd]
- Updated dependencies [dbea404]
  - @hogsend/core@0.65.0
  - @hogsend/attribution@0.65.0
  - @hogsend/email@0.65.0
  - @hogsend/plugin-posthog@0.65.0
  - @hogsend/plugin-resend@0.65.0
  - @hogsend/sms@0.65.0
  - @hogsend/db@0.65.0

## 0.64.0

### Minor Changes

- fc3d943: Hogsend Email — a managed sending path that needs no email provider of your own.

  `@hogsend/plugin-hogsend` is new: an `EmailProvider` that sends over the Hogsend
  relay, so an instance can send with no `RESEND_API_KEY` and no AWS account. One
  TXT record verifies a domain instead of three CNAMEs. Set `EMAIL_PROVIDER=hogsend`.

  Replies are now a first-class signal. A reply to journey mail arrives as
  `email.replied` on the outbound spine, so a journey can wait on it and branch on
  whether a human actually answered. Forwarding to a human address is mandatory
  wherever inbound is enabled — receiving a customer's reply into a database
  nobody reads is worse than not receiving it. A failed forward is recorded rather
  than raised, so it never costs you the event. Auto-responders are stored and
  forwarded but never emitted, so an out-of-office cannot advance a journey or
  start a mail loop.

  Fixes worth calling out:
  - **Attachments were corrupted in transit.** Binary files sent through the
    managed path had every byte above 127 replaced, destroying any PDF, image or
    archive while plain-text attachments survived. Measured against real SES and
    fixed; attachments now arrive byte-identical.
  - **A redelivered bounce was counted twice.** Bounce notifications are
    at-least-once, so the same bounce could advance the suppression counter more
    than once and eventually suppress a deliverable address. Counting and the
    outbound `email.bounced` emit now happen at most once per bounce.
  - **`@hono/zod-openapi` is pinned to 1.4.0.** Version 1.5.2 ships broken type
    declarations that make a fresh scaffold fail `check-types` with 33 errors
    inside the engine, none of them yours. Remove the pin once upstream fixes it.

### Patch Changes

- Updated dependencies [fc3d943]
  - @hogsend/plugin-resend@0.64.0
  - @hogsend/core@0.64.0
  - @hogsend/attribution@0.64.0
  - @hogsend/db@0.64.0
  - @hogsend/email@0.64.0
  - @hogsend/plugin-posthog@0.64.0
  - @hogsend/sms@0.64.0

## 0.63.0

### Minor Changes

- a61adc0: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [a61adc0]
  - @hogsend/attribution@0.63.0
  - @hogsend/core@0.63.0
  - @hogsend/db@0.63.0
  - @hogsend/email@0.63.0
  - @hogsend/plugin-posthog@0.63.0
  - @hogsend/plugin-resend@0.63.0
  - @hogsend/sms@0.63.0

## 0.62.0

### Minor Changes

- 766e7f8: `hogsend login` now opens your browser at the approval page with the code
  prefilled, so approving is one click. The code and a bare URL are still always
  printed — a headless machine, an SSH session, or `--no-browser` completes the
  same flow by hand, and a failed browser open never fails the login. The cloud
  approve page renders the code as an eight-box segmented input: prefilled from
  the link, paste-aware (dashed `XXXX-XXXX` or bare), fully keyboard-navigable,
  and screen-reader labelled per character.

### Patch Changes

- a52f9b1: Resolve the client IP for Better Auth's rate limiter behind Railway's edge. Better Auth ≥1.6.25 refuses a multi-valued `x-forwarded-for` when no `trustedProxies` are configured, and Railway always sends two values — so every caller collapsed onto one shared `/sign-in/email` bucket, and ten failed logins by anyone locked the endpoint for everyone. The engine now sets `advanced.ipAddress.ipAddressHeaders` to `["x-real-ip", "x-forwarded-for"]`; `x-real-ip` is single-valued and overwritten by Railway's edge, so it cannot be forged to dodge the limiter.
- Updated dependencies [a52f9b1]
- Updated dependencies [766e7f8]
  - @hogsend/attribution@0.62.0
  - @hogsend/core@0.62.0
  - @hogsend/db@0.62.0
  - @hogsend/email@0.62.0
  - @hogsend/plugin-posthog@0.62.0
  - @hogsend/plugin-resend@0.62.0
  - @hogsend/sms@0.62.0

## 0.61.0

### Minor Changes

- b8429d6: Identity columns demoted (PRD 07). The identity table is now the thing that RESOLVES a person; `contacts.external_id` / `contacts.anonymous_id` survive as written display mirrors, never dropped.

  Security fix. The feed-read and arrival-stamp guards (`collidesWithIdentified`) and the claim gate (`keysAnotherContact`) now read `contact_aliases` in addition to the identity columns. The column probes are blind to a merged loser's stale keys (its row is soft-deleted), so before this release a publishable caller could present a merged-away external key as `anonymousId` to read that person's pre-merge feed items, or claim the stale key cross-kind and hijack its resolution. Both are closed. Deliberate tightening: an identified contact's email is no longer addressable as an anon id either.

  Resolution reads flip onto the identity table. A stale (merged-away) key now resolves the SURVIVOR at: `/v1/contacts/find`, `DELETE /v1/contacts` (erasure by an old email erases the person it folded into), the admin contact detail and search, the admin bucket members filter, the secret-key feed recipient (email leg), the bucket accessor `has()`, bucket membership checks and reconcile re-confirms, refinement, timezone writes, connector member refs, and journey-run subject probes (which also stop missing anon-keyed subjects — an old bug). The engine's resolver primitives (`findByKey`, `lookupContactIdByKey`, `resolveViaAlias`) keep their column legs as the backstop for deployments whose alias backfill has not run; they and the guards are now the only code that touches the identity columns for lookup.

  The last string-rewrite machinery is gone: a merge no longer rewrites the loser's `user_id` onto the survivor key. History rows keep the key they were written under forever; ownership moves on `contact_id` alone (the merge still dedupes against the contact-scoped unique indexes before re-parenting).

  `contact_id` stays nullable on all five history tables, by design, permanently — each schema column now carries a comment naming its null-producing writer (the refusal path, raw-address sends, contactless enrollment/preferences), and behaviour tests pin that a contactless subject enrolls, runs, and keeps its opt-outs.

  Not changed: both columns keep being written on create/fill-in/merge; `Contact.externalId` and every serialized shape; the `/v1/events` `contactKey` wire field; flag and holdout assignments (`contactKey()` derivation untouched). New read-only ops tool: `scripts/identity-census.sql` reports `contact_id` null counts and alias-vs-column parity — run it before trusting the flip on a large deployment.

### Patch Changes

- Updated dependencies [b8429d6]
  - @hogsend/attribution@0.61.0
  - @hogsend/core@0.61.0
  - @hogsend/db@0.61.0
  - @hogsend/email@0.61.0
  - @hogsend/plugin-posthog@0.61.0
  - @hogsend/plugin-resend@0.61.0
  - @hogsend/sms@0.61.0

## 0.60.0

### Minor Changes

- 76da7e4: Identity flip foundations (PRD 05, T1–T3). `@hogsend/core` gains `bySubject(table, { contactId, userKey })` — the either/or history read scope (`contact_id` when the owner is known, the string `user_id` otherwise; never OR) — and `ConditionContext` now requires `contactId`. The four contact relations join `contact_id → contacts.id` instead of `user_id → contacts.external_id`. Merge/adoption paths stamp `contact_id` inside the same UPDATE that rewrites `user_id` (NULL-guarded: an owned row is never re-parented). Migration 0071 adds three contact-scoped partial unique indexes (`WHERE contact_id IS NOT NULL`) on live journey enrollments, live bucket memberships and email preferences; enrollment and both preference writers catch-and-convert the one 23505 the retained string arbiters cannot see. The contact-id backfill sweep skips stamps that would collide (reported by the verify probe as `duplicates`, not `missing`, so `flipReady` still drains), folds stale preference opt-outs into the stamped twin, and merge folds dedupe by structural owner so a survivor row stamped under a stale key can never be duplicated. Run `packages/db/scripts/preflight-contact-uniqueness.sql` (three zero-row queries) before migrating a large deployment.
- 8e2e098: Identity flip, delivered (PRD 05, T4–T9). Every history read follows the CONTACT instead of the mutable string key: journey entry guards and exit scans, the bucket subsystem (accessors, reconcile, backfill, campaign audiences), email suppression and preferences, tracking-event re-ingests, admin/agent surfaces (including the lift/holdout SQL), and attribution/revenue. Contactless subjects are still read by their string key (`bySubject`'s else-arm) — a permanent, supported state. The string-rewrite machinery is deleted: adoption now stamps `contact_id` (`WHERE user_id = :key AND contact_id IS NULL`) and never rewrites `user_id`, so history stays a frozen record of the key it happened under while ownership lives on the FK. Breaking type changes for direct engine-API consumers: `checkEntryLimit`, `checkEmailPreferences`, `readRecipientPreferences`, `getContactRevenue`, `recordAttributionCredits` and `recoverClickContext` now take a REQUIRED `contactId: string | null`; `resolveEmailSendContext`/`resolveSmsSendContext` results carry `contactId`. The admin events LATERAL owner-guess is gone (the FK names the owner); a soft-deleted owner yields no contact instead of a key-sharing phantom.

### Patch Changes

- Updated dependencies [76da7e4]
- Updated dependencies [76da7e4]
  - @hogsend/attribution@0.60.0
  - @hogsend/email@0.60.0
  - @hogsend/plugin-posthog@0.60.0
  - @hogsend/plugin-resend@0.60.0
  - @hogsend/sms@0.60.0
  - @hogsend/core@0.60.0
  - @hogsend/db@0.60.0

## 0.59.0

### Minor Changes

- 84c0fe9: Every history row now records the contact that owns it. The five string-keyed history tables (`user_events`, `journey_states`, `bucket_memberships`, `email_sends`, `email_preferences`) gain a dual-written `contact_id`: stamped at every insert site from the already-resolved contact where one is in scope, resolved via the new alias-aware `lookupContactIdByKey` probe where it is not, and always best-effort — a bookkeeping resolve that fails degrades to NULL with a warning and can never fail the send, ingest, enrollment or preference write it rides on. A refused anonymous resolve stamps NULL by design; `email_sends` resolution keys on `userId` only, never the recipient address. Journey enrollments validate the contact pin pushed through Hatchet against a live contact row before stamping (a merge landing between ingest and execution would otherwise stamp a soft-deleted loser), and `mergeContacts` repoints all five columns from loser to survivor inside the merge transaction.

  Existing rows are filled by `identity-contact-id-backfill`, a chunked, paced, resumable worker task that runs as a periodic reconcile sweep: boot-enqueued, re-fired whenever the newest completed sweep is older than `CONTACT_ID_BACKFILL_RESWEEP_HOURS` (default 24), idempotent by construction (`contact_id IS NULL` guards every UPDATE), and forceable via `POST /v1/admin/maintenance/backfill-contact-id`. It iterates contacts rather than events, resolves stale merge-era keys through `contact_aliases` (restricted to `external`/`anonymous` kinds; a value those two kinds disagree on is skipped and reported, never guessed), and leaves a row whose key owns no live contact NULL forever — that row is a real observation with no owner.

  `GET /v1/admin/maintenance/contact-id-verify` reports per-table `missing` / `mismatched` / `orphaned` counts under an alias-aware ownership definition, plus `flipReady` — the entry gate for the future release that flips history reads onto the column. When the invariant is broken after a completed sweep the endpoint also emits a structured error log line for alerting. Nothing reads `contact_id` in this release: every query still resolves history through `user_id`, and `insertEnrollment`'s new `contactId` option is optional and back-compatible.

### Patch Changes

- Updated dependencies [84c0fe9]
- Updated dependencies [84c0fe9]
  - @hogsend/attribution@0.59.0
  - @hogsend/core@0.59.0
  - @hogsend/email@0.59.0
  - @hogsend/plugin-posthog@0.59.0
  - @hogsend/plugin-resend@0.59.0
  - @hogsend/sms@0.59.0
  - @hogsend/db@0.59.0

## 0.58.0

### Minor Changes

- aa24d2a: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [aa24d2a]
- Updated dependencies [aa24d2a]
  - @hogsend/db@0.58.0
  - @hogsend/attribution@0.58.0
  - @hogsend/core@0.58.0
  - @hogsend/email@0.58.0
  - @hogsend/plugin-posthog@0.58.0
  - @hogsend/plugin-resend@0.58.0
  - @hogsend/sms@0.58.0

## 0.57.0

### Minor Changes

- baa18a2: A contact is minted by identity, not by observation.

  The engine no longer writes a `contacts` row for pure observation. Three paths
  change: `POST /v1/events` on a publishable (`pk_`) key with nothing asserted,
  `POST /v1/t/arrive` on the unauthenticated (no token) leg, and a feed send whose
  recipient is a bare `anonymousId`. The refusal is inherited by every re-ingest
  derived from a refused event (the feed mark and `feed_cleared` emits, the
  journey holdout emit, a same-user `ctx.trigger`, and the bucket transition and
  fast-expiry timer), so a downstream hop cannot re-resolve the same key and mint
  an `external_id = <anonId>` row, which would be strictly worse than the ghost it
  replaces: that row collides with identified contacts and 403s the visitor out of
  their own feed.

  Nothing is lost. A refused event still writes to `user_events` under the same
  key, still routes to journeys, still evaluates exits and buckets, and is still
  mirrored to analytics. When the visitor later identifies, their anonymous
  history is adopted rather than stranded: events, journey states, bucket
  memberships, sends and preferences repoint onto the new canonical key, and the
  absorbed key is reported in `mergedKeys` so the analytics anon-to-known stitch
  still fires.

  Both arms of that identify do the adoption. Refusing to mint means there is no
  longer a contact row for the anonymous key, so the collide-MERGE arm that used
  to perform this repoint is never reached, and the two arms that ARE reached had
  to learn it. The create arm covers a first identify that supplies the anonymous
  id alongside a new `userId`. The fill-in-link arm covers the case where the
  contact already exists and merely gains the anonymous id — which is what happens
  whenever identity is folded server-side first (a session mints the contact from
  `{ email, userId }` with no anonymous id) and the browser then identifies with
  its anonymous id. That attachment does not move the canonical key, so the old
  key-flip test never fired and the anonymous history stayed orphaned behind a
  contact that looked correctly linked.

  Adoption only ever moves rows the anonymous key actually owns. Identity
  resolution probes the _anonymous_ namespace, so a value that is another
  contact's canonical key (its `external_id`, or its row id when it has neither
  key) misses every probe while still keying all of that contact's rows. Both
  adopting arms therefore prove the key names nobody else before repointing;
  a caller naming someone else's canonical key as their own `anonymousId` gets a
  normal resolve and no history movement. Attaching a key and adopting one are
  separate acts, and only adoption is gated.

  The same arm now also handles a person signing in from a **second device**.
  `contacts.anonymous_id` holds exactly one id, so once the first device has
  claimed it, the second device's id used to be dropped entirely — not stored, not
  aliased, its pre-sign-in history not adopted. It is now recorded in
  `contact_aliases` (which identity resolution already falls back to), so it
  resolves to the same contact, and its history is adopted like any other.

  `@hogsend/plugin-discord` drops `GUILD_PRESENCES` from the gateway worker's
  default intents. It is a privileged intent, so requesting less cannot break a
  deploy that was not already granted it.

  **What you will observe.** Contact counts stop growing from anonymous traffic:
  if your Studio contacts list is dominated by rows with a blank email and a blank
  external id, that growth stops. `discord.presence_active` stops firing.

  **The one change that can surprise a revenue-tracking deploy.** An anonymous
  browser event with no `value` no longer fires conversions, attribution credits
  or funnel progress. `conversions.contact_id`, `funnel_progress.contact_id` and
  `deals.contact_id` are all NOT NULL foreign keys to `contacts.id`, so a refused
  ingest has no degraded write available. The carve-outs, plainly:
  - an event carrying `value` still creates, so e-commerce revenue conversions and
    their attribution credits keep firing anonymously exactly as before;
  - an event carrying a `groups` map still creates, so a pre-login
    `hogsend.group()` still writes the group and the membership;
  - any secret-key (`sk_`) caller still creates, on every path;
  - any event asserting an `email`, or a `userId` proven by a server-minted user
    token, still creates.

  **Keeping the old behaviour.** `ingestEvent` and `ingestTransformResult` take an
  `allowCreate` option that defaults to `true`, so your own ingest calls (webhook
  sources, custom routes, server-side SDK writes) are unchanged, and passing
  `allowCreate: true` explicitly pins that. The three built-in refusal sites above
  are not configurable: to keep minting from browser traffic, identify the visitor
  or write from a secret key. For Discord, toggle PRESENCE in the portal and pass
  an explicit `intents` bitfield including `DISCORD_INTENTS.GUILD_PRESENCES` to
  `createDiscordGatewayWorker`; the `PRESENCE_UPDATE` transform is untouched, so
  the intent is the only switch. `createDiscordRuntime` (the default inline path)
  does not forward an `intents` option, so a worker-hosted deploy that wants
  presence supplies its own `ConnectorRuntime` around
  `createDiscordGatewayWorker`.

  **New public API.** `resolveContactNoCreate` is exported: it resolves an
  identity and returns `{ id: null, resolvedKey }` instead of creating when
  nothing matches. It throws unless the highest-precedence key supplied is
  `userId` or `anonymousId`, because those are the only shapes whose refusal keys
  history on the same string the create arm would have written.
  `resolveOrCreateContact`'s signature and return type are unchanged;
  `ingestEvent` and `ingestTransformResult` gain only the optional `allowCreate`.
  `ingestTransformResult` is now exported too; it was engine-internal.

- 199f4b2: Bucket leave and dwell passes now see members keyed on anything but `external_id`.

  `bucket_memberships.user_id` holds the canonical contact key
  (`external_id ?? anonymous_id ?? id`), but every leave, TTL, dwell and re-eval
  query joined `contacts.external_id = bucket_memberships.user_id`. A contact
  whose canonical key is not its `external_id` — an email-only contact keyed on
  its uuid, or an anonymous one keyed on its `anonymous_id` — was therefore a
  one-way door: the join scan already reads the coalesce key, so it could be
  enrolled, but it was never left, never dwell-fired and never re-evaluated. Its
  `maxDwell` TTL never expired and its dwell schedules never ran. The join scan
  was corrected for exactly this reason and the leave side was never brought
  along; the comment there already says joining on `external_id` "would silently
  drop exactly the dormant email-only contacts this cron exists to reconcile".

  Nine queries now join on the same `coalesce(external_id, anonymous_id, id)` key: the five cron
  passes above, and the bucket accessor's `count()`, `has()` and `members()` (two queries). Those move
  TOGETHER on purpose. Correcting the cron alone would make it act on members the accessor still could
  not see — dwell fires and leave emissions for people `count()` reports as absent, and `has()`
  returning false for a real member. A non-obvious divergence introduced by the fix is worse than the
  consistent blind spot it replaces. The accessor sites are pure reads: they emit nothing and change no
  membership, so they carry none of the first-tick hazard below.

  Correcting it makes a previously-stranded cohort due all at once, and a dwell
  reaction is a full journey that can send email, so the first tick would deliver
  a backlog of months-old lifecycle messages. It does not. The first sweep after
  this upgrade claims that cohort per bucket and resets its membership-age clocks
  to that instant — the dwell anchor moves to now, dwell stamps clear, and a
  `maxDwell` TTL is re-armed a full window out — then skips that bucket for that
  one tick. Nothing is emitted and nothing is silently swallowed: every age-driven
  emission still happens, measured from the moment the cron could first see the
  member. Criteria-driven leaves are deliberately not deferred, because they
  evaluate against present-day events rather than membership age.

  The claim is recorded on a new nullable `bucket_configs.coalesce_claimed_at`
  column so it runs exactly once per bucket. It runs even when the cohort is
  empty, which costs a new deployment one no-op reconcile tick per bucket, once.

  **What you will observe.** Buckets containing email-only or anonymous members
  report leaves and dwell fires that previously never arrived. If you have such
  members sitting far past a `maxDwell`, expect their leave one full `maxDwell`
  window after the upgrade rather than immediately.

  Known remaining asymmetry, unchanged here: the campaign audience query for a bucket still joins
  `external_id`, so a bucket-targeted campaign still omits these members. Correcting it changes who
  receives a broadcast, so it is a product decision and is deliberately not bundled.

- dab3005: The identity table becomes the source of truth for key resolution.

  `contact_aliases` — until now a fallback consulted only after the identity
  columns missed, populated only on merge/promote — is promoted to the primary
  resolution index. Four changes, no schema migration:
  - **Alias-first resolution.** `findByKey` probes `contact_aliases` first (one
    joined statement with a live-target rule: an alias pointing at a soft-deleted
    contact produces no row and falls through), then the identity columns, then
    the row-uuid fallback, exactly as before. With an empty alias table behavior
    is byte-identical to the old order.
  - **Dual-write.** Every resolver arm (create / fill-in-link / collide-merge)
    now ensures an alias row per identity column the contact carries, with
    `reason: 'resolve'`. Existing `promote`/`merge` rows keep their provenance; a
    `(kind, value)` owned by another contact is never repointed (logged as
    `identity.alias.conflict` — kind and contact id only, never the value).
  - **Backfill.** New `identityAliasBackfillTask` (chunked, idempotent,
    resumable; `dryRun` supported) fills the table for pre-existing contacts. The
    worker enqueues it once at boot (skipped when a completed job record exists);
    `POST /v1/admin/identity/alias-backfill` forces a re-run and
    `GET /v1/admin/identity/alias-backfill/{jobId}` polls it. The read-only
    parity probe `GET /v1/admin/identity/alias-parity` reports, per kind, keys
    where alias-first and column-first resolution disagree — `diverged` should
    be 0; if it is not, that is pre-existing data corruption to fix on its own
    (roll back to the previous release, repair, re-upgrade).
  - **Erasure.** Soft-deleting a contact (public `DELETE /v1/contacts`, admin
    delete, agent tool) now deletes EVERY `contact_aliases` row keyed to that
    contact — regardless of `reason` or `from_contact_id` — since each such row
    holds that person's own identity key. Merge-trail rows under a surviving
    contact are untouched.

  New exports: `identityAliasBackfillTask`, `runIdentityAliasBackfill`,
  `enqueueIdentityAliasBackfill`, `identityAliasParity`,
  `deleteIdentityAliasesForContact` (call it from any consumer-built deletion
  flow that soft-deletes `contacts` rows directly),
  `IDENTITY_ALIAS_BACKFILL_FORMAT`, and the `AliasParityRow` /
  `IdentityAliasBackfillInput` / `IdentityAliasBackfillResult` types.

- dab3005: Many keys per person: a second value for any identity kind is an identity row,
  never a silent drop.

  The `contacts` columns hold one slot per kind, so a second anonymous id, email,
  external id or discord id used to be dropped — and a later resolve on the
  dropped value minted a duplicate person. Now every supplied key the columns
  cannot hold is recorded in `contact_aliases` through one uniform claim path, on
  the fill-in-link arm and the collide-merge arm alike, and resolves back to the
  same contact. Only a newly claimed anonymous key adopts orphaned pre-identify
  history; other kinds add a resolution edge and move nothing.

  **Security tightening (breaking only for pathological inputs).** Claims of
  `external`/`anonymous` values are now uniformly gated: a value that is another
  live contact's CANONICAL key is refused — no column write, no identity row, no
  history move — and logged as `identity.claim.refused_foreign_key` with the kind
  and contact id (never the value). Previously one attach arm shipped ungated: a
  caller could have a victim's canonical key written into their own
  `anonymous_id` column (and worse, an ungated `external_id` attach could flip
  the caller's canonical key onto a string another person's history keys on). An
  operator whose ingest legitimately supplies one contact's canonical key as a
  different person's id will see those claims refused; grep the log line above to
  find them.

  **Bell fix.** The feed's anonymous recipient resolver now falls back to the
  identity table, so a SECOND device whose anon id is held as an identity row is
  recognized: its mark/clear re-ingests fold into the owning contact instead of
  being refused and stranding events under the raw device id.

  Internals: `anonAliasAlreadyHeld` is gone — first-claim detection is structural
  (`ON CONFLICT` + `RETURNING` on the `(alias_kind, alias_value)` unique index),
  so a browser that identifies on every page load cannot re-adopt or re-fire the
  analytics anon→known stitch. `keysAnotherContact` and `repointOwnHistory`
  deliberately remain: they guard string-keyed history and are PRD 05's to
  retire.

- dab3005: Trust is a property of the key: the resolver accepts an explicit
  `ResolvePolicy`.

  `resolveOrCreateContact`, `resolveContactNoCreate`, `ingestEvent` and
  `ingestTransformResult` gain an optional `policy` option, and the
  `ResolvePolicy` / `IdentityKind` types are exported. A policy declares the
  caller's trust once — `create` ("on-miss" | "refuse-on-miss"), `allowMerge`
  ("any" | "anonymous-only"), and `trustedKinds` (the key kinds this caller is
  authorized to assert) — instead of the resolver re-deriving it from
  `restrictToAnonymous`/`allowCreate` plus which keys happen to be present.
  Every built-in caller now declares its policy explicitly.

  Behaviour is identical for every reachable input:
  - The legacy `restrictToAnonymous` / `allowCreate` fields stay accepted and
    honoured, now marked `@deprecated`. An absent policy means exactly what it
    always did. Supplying both shapes on one call throws — no precedence rule
    exists.
  - The refusal key remains DERIVED (`userId ?? anonymousId`) inside
    `resolveContactNoCreate` and is never accepted from a caller.
  - `allowMerge: "never-identified-pair"` is a reserved value naming the
    not-yet-implemented "never merge two already-identified persons" rule;
    selecting it throws.
  - `trustedKinds` is enforced: a supplied key whose kind is absent from the
    caller's declared `trustedKinds` now throws — before any advisory lock is
    taken, before the transaction opens, and without writing a row. The default
    when no policy is supplied trusts all four kinds, so callers on the legacy
    shape are unaffected, and every built-in route is already gated one layer
    up — the throw is defence in depth against a future route that forgets the
    gate, not a behaviour consumers can reach today.

### Patch Changes

- ac82f01: Bucket criteria now read the contact behind an email-only or anonymous member.

  `bucket_memberships.user_id` holds the canonical contact key
  (`external_id ?? anonymous_id ?? id`), but the real-time membership check looked
  that contact up by `external_id` alone. A contact whose canonical key is not its
  `external_id` — an email-only contact keyed on its uuid, or an anonymous one
  keyed on its `anonymous_id` — was never found, and two things followed.

  Property criteria evaluated against `{}` instead of the person's real state, so
  every property leg silently answered "absent" for them. A bucket asking for
  `plan == "pro"` never matched a member who genuinely was on Pro.

  More seriously, the soft-delete guard is driven by the row that lookup returns.
  When the lookup found nothing, `deleted_at` was never read, so a **soft-deleted**
  email-only or anonymous contact could still transition buckets and emit
  `bucket:entered` / `bucket:left` — the one thing that guard exists to prevent.

  Both now resolve on the same `coalesce(external_id, anonymous_id, id)`
  expression the cron's join scan already uses. That scan was corrected for
  exactly this reason, and its comment says why: joining on `external_id` "would
  silently drop exactly the dormant email-only contacts this cron exists to
  reconcile". This applies the same correction to the real-time path.

  **What you may observe.** Buckets with property criteria start matching
  email-only and anonymous members who genuinely satisfy them and were previously
  invisible, so those buckets can gain members. The change is incremental — each
  affected contact is re-evaluated when they next generate an event, not in a
  sweep — so there is no backlog burst. Soft-deleted contacts stop transitioning
  entirely.

  **Known, and deliberately not fixed here.** The cron's leave, TTL and dwell
  passes still join `external_id`, so such a member enrolled by the cron is still
  never left or dwell-fired by it. That fix needs a first-tick guard: a member
  sitting past its `maxDwell` for months would otherwise fire immediately, and a
  dwell reaction is a full journey that can send email — a backlog of months-old
  lifecycle messages to real recipients. The same `external_id` join also affects
  the bucket accessor (`count`/`has`/`members`) and the campaign audience query,
  the latter changing who receives a broadcast. Those carry different blast
  profiles and are handled separately rather than bundled here.

- f118017: A campaign targeting a bucket now reaches every member of that bucket.

  `bucket_memberships.user_id` holds the canonical contact key
  (`external_id ?? anonymous_id ?? id`), but the audience query joined
  `contacts.external_id`. A contact whose canonical key is not its `external_id`
  — an email-only subscriber keyed on its uuid, someone who gave you their
  address but never created an account — matched nothing and was silently dropped
  from the recipient list.

  They were genuine active members of the bucket. They simply never received the
  campaign, and nothing surfaced it: a send report reading "40 of 40 delivered"
  looks complete whether or not the audience was built correctly.

  **What you will observe.** The next bucket-targeted campaign reaches those
  members, so recipient counts rise. Nothing is sent retroactively — this changes
  who a FUTURE send resolves, not history.

  Suppression is unaffected. Every gate lives in the same condition set applied to
  this query and is keyed on the recipient email rather than the join column, so a
  newly-visible member passes the identical unsubscribed/suppressed check as
  everyone else, and the mailer re-checks preferences per send.

- 8bc5420: A managed-link click no longer mints a contact.

  `pushLinkClickEvent` re-ingests the first-party `link.clicked` bus event keyed
  on the link's `distinctId`. It did so with creation allowed, and `mintLink`
  copies whatever `distinctId` the caller passes for a `personal` link — so a link
  minted for a visitor who was never identified carried an anonymous key, and
  clicking it wrote `external_id = <anonId>`.

  That row is strictly worse than the ghost the previous release removed: it
  answers `collidesWithIdentified`, which is what the publishable feed read and the
  arrival stamp consult, so the visitor is then 403-locked out of their own feed.
  The click re-ingest is a re-ingest derived from an earlier observation, and a
  refusal is inherited by every derived re-ingest — the same law the feed marks,
  `feed_cleared`, the journey holdout emit and the bucket transitions already
  follow. This one path was missed.

  Nothing is lost. The click still redirects, the `link.clicked` event still stores
  under the same key, and journeys that trigger or `waitForEvent` on a link click
  are unaffected — only the contact row is skipped. A link whose `distinctId` names
  a contact that does exist resolves exactly as before.

  Also corrects a comment on the `PUT /v1/contacts` request schema that claimed
  identity was required. On the publishable path it is not: the route gates with
  `gatePublishableIdentity`, which allows a caller who claims nothing, and the
  create arm has no anonymous clamp — so a hand-rolled `pk_` request sending only
  `anonymousId` still mints an anonymous-only contact. That behaviour is unchanged
  and remains deliberately deferred (refusing needs a nullable `id` on a published
  response schema); only the comment was wrong.

- Updated dependencies [199f4b2]
- Updated dependencies [baa18a2]
  - @hogsend/db@0.57.0
  - @hogsend/attribution@0.57.0
  - @hogsend/core@0.57.0
  - @hogsend/email@0.57.0
  - @hogsend/plugin-posthog@0.57.0
  - @hogsend/plugin-resend@0.57.0
  - @hogsend/sms@0.57.0

## 0.56.0

### Minor Changes

- 0a453d3: Refinement now lands enrichment on the contact's canonical fields (`title`,
  `seniority`, `company`, `company_domain`, `company_employees`, ...) instead of a
  parallel `refined_*` namespace, and provenance moves into one nested
  `enrichment: { provider, at }` object. Facts are written fill-if-absent, so a
  paid vendor lookup never overwrites first-party data you already set; a
  candidate-narrowing touch channel keeps fit buckets re-evaluating even when the
  value was already present. The domain lookup precedence is reordered so the
  enrichment ledger key stays replay-stable now that `company_domain` is both a
  lookup input and a vendor output, and legacy `refined_*` ledger rows are
  canonicalized on a cache hit.

### Patch Changes

- Updated dependencies [0a453d3]
  - @hogsend/attribution@0.56.0
  - @hogsend/core@0.56.0
  - @hogsend/db@0.56.0
  - @hogsend/email@0.56.0
  - @hogsend/plugin-posthog@0.56.0
  - @hogsend/plugin-resend@0.56.0
  - @hogsend/sms@0.56.0

## 0.55.0

### Minor Changes

- 8e57f4d: Bucket transitions no longer mint phantom contacts for anonymous-only visitors.

  `emitBucketTransition` re-ingested every transition with `userId` and no
  `contactId` provenance pin. For a contact whose canonical key is its
  `anonymous_id`, `resolveOrCreateContact` treats that key as an EXTERNAL one — it
  probes `external_id`, `external`-kind aliases and a uuid-shaped fallback against
  `contacts.id`, but never `anonymous_id` — so every probe missed and the create
  arm inserted a duplicate row with `external_id` set to the anonymous id.

  A browser visitor tracked with a publishable key and never identified is the
  ordinary shape here, so this affected every bucket on every enter and leave, not
  one feature. Contacts carrying an email were spared the twin but had a synthetic
  `external_id` stamped onto the real row as a side effect of the transition.

  The resolved contact id is now threaded through as an optional pin, into both
  the per-bucket alias and generic re-ingests, at six of the seven call sites. The
  fast-expiry timer deliberately does not pin: it wakes with only its Hatchet
  payload, which is reachable from public ingest, and pinning to a caller-supplied
  row id would be worse than not pinning.

  Identity resolution itself is unchanged — `resolveOrCreateContact` still does not
  probe `anonymous_id` for a bare `userId`, because that would alter every public
  ingest path rather than the one code path with the bug.

  Fixes #608.

- 8e57f4d: Make the opt-in provider plugins actually loadable at runtime.

  The Apollo, Postmark and Twilio env presets could never work in a bundled
  consumer — which is every scaffolded app. Setting `APOLLO_API_KEY`,
  `POSTMARK_SERVER_TOKEN` or the Twilio credentials registered nothing, and the
  feature silently did nothing while the deploy looked healthy.

  Each plugin is reached through a guarded dynamic import whose specifier is
  assembled at runtime so `tsc` will not resolve it for consumers without the
  package. That also hides it from the bundler, so Node loads the package from
  `node_modules` at run time — and all three published raw `src/` as their runtime
  entry, where Node refuses to strip types.

  Two failures stacked. Apollo, as a direct dependency, resolved and then died on
  type stripping. Postmark and Twilio are engine `optionalDependencies`, which
  pnpm installs under `.pnpm/` but never links at the consumer's top level, so
  they failed to resolve at all — the import runs from the consumer's bundle, not
  the engine's.

  **The plugins now ship a built `dist/` as their runtime entry.** `types` still
  points at raw `src/`, so nothing changes for type-checking. `@hogsend/sms` gains
  a `./types` subpath export, which `plugin-twilio` uses for `SmsSendError`
  instead of the package barrel — that barrel was pulling the entire react-email
  render stack into the plugin bundle, 1.6 MB for one error class, now 8 KB.

  **Failure messages now tell the truth.** One shared loader replaces three
  divergent `catch` blocks: the enrichment one reported every failure as "is not
  installed" including when the package was installed, so the fix it prescribed
  could not work, and the SMS one logged nothing at all. Failures are classified
  as not-installed, load-failed or missing-export, and classification inspects the
  error message rather than the code alone — otherwise a plugin's own missing
  dependency gets reported as the plugin being absent.

  **`create-hogsend` gains `--with apollo|postmark|twilio`** (repeatable and
  comma-separated) plus an interactive multiselect. Selecting one pins the plugin
  as a direct dependency of the generated app and surfaces its credential block in
  `.env.example`. Nothing is wired in code: the engine's env preset registers the
  provider once the package is present and the credential is set.

  **Upgrading:** if you set one of these credentials, add the matching package to
  your app — `pnpm add @hogsend/plugin-apollo` (or `-postmark` / `-twilio`). It
  must be a direct dependency; the engine's `optionalDependencies` entry is not
  enough, because your app bundles the engine and the import resolves against your
  `node_modules`. The boot log now names this precisely when it happens.

  `release-doctor` fails if an opt-in plugin's runtime entry is raw TypeScript,
  and the scaffold verifier now loads the plugin from a built app under plain
  `node`, so this cannot regress silently.

### Patch Changes

- Updated dependencies [8e57f4d]
- Updated dependencies [8e57f4d]
  - @hogsend/attribution@0.55.0
  - @hogsend/core@0.55.0
  - @hogsend/db@0.55.0
  - @hogsend/email@0.55.0
  - @hogsend/plugin-posthog@0.55.0
  - @hogsend/plugin-resend@0.55.0
  - @hogsend/sms@0.55.0

## 0.54.0

### Minor Changes

- b62877a: Add refinement: pull person and company intelligence for a known contact from an
  enrichment provider and land it as flat `refined_*` contact properties, so a
  behaviour-derived bucket can be qualified by fit.

  `refineContact()` is a standalone import, never a `ctx` method — the same shape
  as `sendEmail()` and `sendSms()`. It never throws: every failure mode comes back
  as a status, so a vendor outage cannot escape into the journey run that called
  it. It writes through `ingestEvent`, which is the only path that re-runs bucket
  membership, so the loop closes synchronously.

  `EnrichmentProvider` is a new BYO-provider kind in `@hogsend/core`, authored with
  `defineEnrichmentProvider()` and following the email/SMS/analytics pattern:
  vendor-neutral contract, registry plus container resolution in the engine, and a
  thin plugin package. `@hogsend/plugin-apollo` is the reference implementation.

  Every lookup costs money, so the controls ship with the feature rather than
  after it. The `enrichment_lookups` ledger is one row per provider and lookup key,
  and that single unique index serves as the TTL cache, the negative cache, and the
  exactly-once guarantee at once. `ENRICHMENT_MONTHLY_LOOKUPS` is a hard monthly cap
  that fails closed, and it counts vendor CALLS rather than rows, so a `force`
  refresh loop cannot spend past it. Note the default is `0`, meaning uncapped: set
  it deliberately per environment.

  `GET /v1/admin/contacts` gains `orderBy=property` with `orderProperty`, which
  ranks contacts by a numeric property inside the jsonb bag under a
  `jsonb_typeof` guard, so one non-numeric value cannot take the endpoint down.
  This is what turns a bucket into a list you can work through.

  `contact.refined` joins the outbound webhook catalog, emitted only on a genuine
  refinement. A cache hit spends nothing and changes nothing a subscriber has not
  already heard about, so it emits nothing.

  Also extracts `withDurableGate`, which owns the positional-journal ordering in
  one place rather than leaving every durable helper to re-derive it by hand, and
  adds a reusable harness that asserts a durable function's call journal is
  identical across every return path. Four bugs of that class shipped in this
  release before the primitive existed, each one green on every gate.

### Patch Changes

- Updated dependencies [b62877a]
- Updated dependencies [b62877a]
  - @hogsend/attribution@0.54.0
  - @hogsend/email@0.54.0
  - @hogsend/plugin-posthog@0.54.0
  - @hogsend/plugin-resend@0.54.0
  - @hogsend/sms@0.54.0
  - @hogsend/core@0.54.0
  - @hogsend/db@0.54.0

## 0.53.0

### Minor Changes

- 53757e3: hs.links resource with idempotent minting. POST /v1/admin/links accepts an
  idempotencyKey (slugless dedupe) and a source field, and returns the existing
  link on a compatible slug re-mint instead of a 409. The client gains
  hs.links.create/get/list/update/archive/qr/qrUrl.

### Patch Changes

- Updated dependencies [53757e3]
- Updated dependencies [53757e3]
  - @hogsend/attribution@0.53.0
  - @hogsend/core@0.53.0
  - @hogsend/email@0.53.0
  - @hogsend/plugin-posthog@0.53.0
  - @hogsend/plugin-resend@0.53.0
  - @hogsend/sms@0.53.0
  - @hogsend/db@0.53.0

## 0.52.1

### Patch Changes

- 3b63180: Fix #591: a crash-replay of a resolved filtered/group `ctx.waitForEvent` no longer fails the run with Hatchet's positional-journal non-determinism error when the journey has further durable primitives after the wait.

  The `__waits__` terminal mark used to early-return the recorded outcome before re-issuing the wait's durable call, so the replay's next primitive landed on the wrong journal slot (and a re-computed sleep duration would have failed the param check even if it hadn't). The wait now NEVER skips a durable call on replay — instead every non-journaled input the control flow branches on is frozen set-once under `__waits__`: each scan result (`<label>:scan:<n>`, misses included), each arm's remaining-ms (`<label>:arm:<n>`, which is also the sleep parameter), and the deadline itself (`<label>:deadline`, independent of the resolution-cleared `waitDeadline` column). The replay walks the identical branch sequence, Hatchet answers each re-issued `waitFor` from the journal instantly, and the recorded outcome returns verbatim.

  The unfiltered leg's `lookback` pre-check is frozen the same way (`<label>:lookback`) — whether a wait resolved via lookback is also a branch in front of a durable call, and it now registers the wait label, so an intra-run duplicate label on a lookback wait throws the loud collision error instead of silently replaying a stale hit.

  Waits armed by 0.52.0 resume fine under this engine (the recorded deadline seeds from the stored `waitDeadline`); runs that already failed with the non-determinism error are terminal and re-enter on their next trigger.

- Updated dependencies [3b63180]
  - @hogsend/attribution@0.52.1
  - @hogsend/core@0.52.1
  - @hogsend/db@0.52.1
  - @hogsend/email@0.52.1
  - @hogsend/plugin-posthog@0.52.1
  - @hogsend/plugin-resend@0.52.1
  - @hogsend/sms@0.52.1

## 0.52.0

### Minor Changes

- b6b998a: Group-scoped durable waits: `ctx.waitForEvent` and `ctx.history.hasEvent` gain
  a `group` option — a person-scoped journey parks until ANY member of the
  enrolled user's group fires the event. Key resolution is replay-stable
  (explicit `{ type, key }` → the trigger event's `groups` association → the
  recorded key → the user's sole live membership, which records under
  `journey_states.context.__groupKeys__`; ambiguity throws
  `GroupScopeUnresolvableError` instead of guessing). Results gain
  `actorUserId` — WHO fired the resolving event — on every non-timeout hit,
  including plain user-scoped waits (note: consumer tests doing exact equality
  on wait results will see the new field). All group waits ride the durable
  re-arm leg, and every filtered wait's outcome is now frozen set-once under a
  `__waits__` terminal mark and replayed verbatim — a redeploy after a resolved
  wait can no longer flip the run onto the timeout branch (this also hardens
  pre-existing `where`-filtered waits; duplicate wait labels in one run now
  throw). The ingest push carries the event's `groups` map; the
  `@hogsend/testing` harness simulates group scope (`triggerGroups` option,
  scripted-event `groups`, loud error when a bare-string type can't resolve);
  the scaffold ships a commented `groups.d.ts` `GroupTypeMap` augmentation stub
  for typed `group:` options. Journey Blueprints' wait node does NOT gain the
  option (code-first journeys only, a documented deferral); group-level
  journeys and group-level throttle stay deferred.

### Patch Changes

- Updated dependencies [b6b998a]
- Updated dependencies [b6b998a]
  - @hogsend/attribution@0.52.0
  - @hogsend/db@0.52.0
  - @hogsend/email@0.52.0
  - @hogsend/plugin-posthog@0.52.0
  - @hogsend/plugin-resend@0.52.0
  - @hogsend/sms@0.52.0
  - @hogsend/core@0.52.0

## 0.51.0

### Minor Changes

- 6242b49: Campaign send stats now attribute via the indexed `email_sends.campaign_id`
  column instead of LIKE-scanning the idempotency key (fixes #572). The column
  has been the designed carrier since migration 0051 backfilled it — the key is
  dedup-only, and suppressed sends never write one, so a key scan could never
  see them.

  Switched read sites: the admin campaign stats aggregate + per-step breakdown
  (the step number still lives only in the key, so step rows anchor on the
  step-scoped pattern scoped to the FK first), the Impact overview campaigns
  rollup (the `split_part` + UUID-guard parsing is gone), the admin emails
  `?campaignId=` filter (now uuid-validated), and campaign-wave engagement
  cohorts.

  Campaign stats gain an additive `skipped` count: keyless FK-attributed rows —
  suppressed or test-mode-blocked sends that were never dispatched. `sends` and
  `failed` are now explicitly scoped to keyed rows so they keep meaning
  "dispatch attempts"/"dispatch failures" (suppression shares the row-level
  `failed` status). Studio's `CampaignStats`/`CampaignStepStats` types carry the
  new field.

- 8630d07: Registry-fed pickers across the Studio: searchable two-pane selectors (PostHog-style list + detail pane) replace every free-typed identifier — events (trigger bolt, usedBy journeys, first/last seen, occurrences), people (server-searched, profile card with identity keys/groups/properties and an open-profile deep link), sources (registered connectors labeled and zero-backfilled, engine origins explained), plus a groups type filter, template/journey comboboxes, and open-vocabulary escape hatches everywhere. New admin endpoints: `GET /v1/admin/events/sources`, `GET /v1/admin/groups/types`, `firstSeenAt` on `/v1/admin/events/names`, `templates` on the targeting catalog, `providers` on deals stats, and a `/contacts?contact=<id>` deep link into the contact drawer.
- 72bb45d: Policy-gated sends get a first-class `suppressed` status (new
  `email_send_status` enum value, migration 0063). Suppression and test-mode
  blocks used to write the same `failed` status as real dispatch failures —
  and since a provider failure releases its idempotency key so a retry can
  re-attempt, the two row shapes were byte-identical, which made the campaign
  stats' `skipped`/`failed` split unsound (a provider failure would have been
  reported as "suppressed" and `failed` could never fire in production).

  Campaign stats and the Impact rollup now discriminate on status alone:
  `skipped` = `suppressed` rows, `failed` = failed at dispatch, `sends` =
  everything that was actually attempted. The always-zero per-step `skipped`
  is dropped from the step breakdown (suppressed rows write no step key), and
  the per-step queries now run concurrently. Frequency caps and journey
  `meta.suppress` min-gap checks exclude `suppressed` rows exactly like
  `failed` ones (neither reached the inbox). Studio renders the new status as
  a dim (non-destructive) terminal chip and offers it in the sends filter.

  Pre-existing suppressed rows (written as `failed`, keyless) are left as-is —
  they are genuinely indistinguishable from historical provider failures; the
  split is authoritative for rows written from this version on.

### Patch Changes

- ee234f5: The flags reconciler's "key already owned by a non-code flag" warn now names
  the resolution (fixes #574): set `origin = 'code'` on the row if it should be
  contract-synced from `defineFlag`, or remove the same-key definition.
  Behavior is unchanged — operator-owned rows are still never touched; the
  papercut was that `origin` defaults to `"native"` on insert, so rows seeded
  out-of-band for code-defined keys tripped a dead-end warn on every boot.
- Updated dependencies [6242b49]
- Updated dependencies [72bb45d]
  - @hogsend/attribution@0.51.0
  - @hogsend/core@0.51.0
  - @hogsend/email@0.51.0
  - @hogsend/plugin-posthog@0.51.0
  - @hogsend/plugin-resend@0.51.0
  - @hogsend/sms@0.51.0
  - @hogsend/db@0.51.0

## 0.50.0

### Minor Changes

- 2e9e20b: Add first-class groups — account/team/company-level tracking, Hogsend's sovereign, standalone answer to PostHog group analytics.

  A group is identified by its `(groupType, groupKey)` natural key and carries its own property bag and members. New `groups` + `group_memberships` tables (natural key partial-unique on live rows) and a `user_events.groups` per-event association map back the model DB-first: everything works with zero analytics provider. When PostHog is configured it's an automatic win — event associations forward as `$groups` and property writes call `groupIdentify` via the new optional group wire on the neutral `AnalyticsProvider` contract.

  The security boundary is explicit: group property writes, membership mutations, and reads are secret-key only (the `/v1/groups` HTTP API, the `@hogsend/client` `groups.*` resource, and the HMAC-signed Segment `group` webhook). Publishable/browser keys may ONLY associate — attach a `groups` map to an ingested event via `hogsend.group()` (`@hogsend/js`) / `useGroup()` (`@hogsend/react`) → `POST /v1/events` — never write group properties or read groups.

  Also ships: the Segment `group` integration, three outbound webhook events (`group.identified` / `group.member_added` / `group.member_removed`, emitted from the intent-layer routes only), and observe-only Studio views (groups list + detail). Group-level journeys are deliberately deferred — journeys stay person-scoped for now.

  An optional base-currency FX lens (`BASE_CURRENCY` + a sovereign operator-supplied `FX_RATES` sheet by default, opt-in Frankfurter/ECB rates cached in the new `fx_rates` table, or a BYO `FxRateProvider`) adds converted `revenueBase` figures and base-converted `sort=revenue` ranking to the admin group revenue views — off by default, fail-soft throughout, with the per-currency totals staying the untouched source of truth. The base currency is also settable live from Studio (Settings → Currency, `GET/PUT/DELETE /v1/admin/settings/fx` over the new generic `operator_settings` table): the stored setting wins over env (an explicit `null` = lens off), resolves per request with no reboot, and a static sheet quoted in a different base honestly serves nothing rather than mis-converting.

- 5cbec50: Add `ctx.variant(key, arms)` — a deterministic, recorded, equal-split A/B
  primitive for journeys. Assignment is a pure sha256 bucket over
  `variant:<journeyId>:<key>:<userId>` (no RNG, no clock — replay-law safe;
  statistically independent of holdout assignment), recorded once per enrollment
  under the reserved `journey_states.context.__variants__` bag and replayed
  VERBATIM within that enrollment even across deploys that change the arms
  array. Zero durable Hatchet calls. Keys are STRICTLY validated against
  `/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/` (1-64 chars, no `:`, no spaces); arms
  are validated only on fresh assignment (an in-flight enrollment with a
  recorded arm never crashes on a later malformed deploy). The engine now strips
  all four reserved namespace keys (`__once__`, `__digest__`, `__throttle__`,
  `__variants__`) from trigger-event properties before seeding journey context,
  so a publishable-key event can never pre-fill a reserved bag. The journey test
  harness gains matching `ctx.variant` support plus a
  `variants: Record<string, string>` seed option.
- 5cbec50: Weekly `impact.digest` outbound event: an engine-owned cron (Mondays
  09:00 UTC by default, `IMPACT_DIGEST_CRON`) detects newly shipped journey
  versions/labels and holdout-lift win-probability crossings
  (`IMPACT_DIGEST_WIN_PROB`, default 0.95, clamped 0.5–0.999) and emits one
  facts-only digest to subscribed webhook endpoints — inert with no
  subscriber. The outbound catalog grows to 30 events; the PostHog and
  Segment destination presets skip the person-less digest event. Shipped
  entries are structurally observational (no lift fields on the type); lift
  entries are holdout-backed causal.
- dc6a13d: Add an Intercom/Fin webhook-source preset: Intercom conversation topics become
  `support.*` lifecycle events (`conversation_started`, `resolved`, `escalated`,
  `rated`), verified with Intercom's `X-Hub-Signature` SHA1 scheme via the
  signature-verify escape hatch and the shared constant-time compare. Identity
  keys on the customer's own app user id (Intercom `external_id`) with email
  co-resolution, so support activity folds onto the existing contact instead of
  minting a twin; the notification id becomes the idempotency key for
  at-least-once redelivery dedup. Set `INTERCOM_CLIENT_SECRET` to auto-enable at
  `POST /v1/webhooks/intercom`.
- 0c1852c: Add a deterministic, zero-infrastructure journey test harness with virtual time,
  scripted events and state, captured effects, scenario tables, and optional
  Vitest mailbox matchers. Expose journey run functions, share production schedule
  and enrollment semantics, and include a tested scaffold example. Journey email
  and SMS history now excludes attempts that never reached a provider. pnpm-based
  scaffolds pin the repository-supported pnpm 11 toolchain so clean-consumer
  verification uses the same package manager locally, in CI, and in Docker.

### Patch Changes

- Updated dependencies [2e9e20b]
- Updated dependencies [2e9e20b]
- Updated dependencies [0c1852c]
- Updated dependencies [0c1852c]
  - @hogsend/attribution@0.50.0
  - @hogsend/email@0.50.0
  - @hogsend/plugin-resend@0.50.0
  - @hogsend/sms@0.50.0
  - @hogsend/db@0.50.0
  - @hogsend/core@0.50.0
  - @hogsend/plugin-posthog@0.50.0

## 0.46.1

### Patch Changes

- d88f5af: Studio: fix 404 docs links in the Setup checklist and correct Deals copy that wrongly implied a CRM provider is required.

  The attribution readiness checks (arrival capture, valued events, conversions firing, attribution credits) linked to `docs.hogsend.com/conversions/impact`, which is missing the `/docs/` path segment and 404s; they now point at `/docs/conversions/impact`. The remaining readiness checks and the Studio sidebar "Docs" link used a bare docs URL that resolved to the marketing homepage — each now points at its relevant docs page (hatchet, email, data-api auth, production email, PostHog setup, and the docs index).

  The Deals view's "No deals yet" empty state told users to wire a CRM provider as the only way to get deals. Deals are event-native first — any ingested event matching a `defineFunnel` trigger mints a deal under the synthetic `events` provider — so a CRM is one optional source, not a requirement. The copy now leads with the event-native path and drops CRM-only framing from the "No deals match" state and the page header.

- Updated dependencies [d88f5af]
  - @hogsend/attribution@0.46.1
  - @hogsend/core@0.46.1
  - @hogsend/db@0.46.1
  - @hogsend/email@0.46.1
  - @hogsend/plugin-posthog@0.46.1
  - @hogsend/plugin-resend@0.46.1
  - @hogsend/sms@0.46.1

## 0.46.0

### Minor Changes

- 4fbdab6: Agent-drivable scaffolding: the whole scaffold → bootstrap → run path now works with zero prompts.
  - **Fixed: the env-driven first admin actually works.** The scaffolded `src/index.ts` now calls `bootstrapAdminFromEnv` — bootstrap, `env.example`, and the CLI skill all documented that setting `STUDIO_ADMIN_EMAIL` mints the first admin on boot, but the template never wired the call, so it silently minted nothing. **Apps scaffolded before this version:** add `bootstrapAdminFromEnv` to your `@hogsend/engine` import in `src/index.ts` and call `await bootstrapAdminFromEnv({ client });` right before `bootstrapApiKeyFromEnv` to activate the documented path.
  - **New scaffold flags:** `--admin-email` / `--admin-password` preset the first Studio admin (written into `env.example`; minted on first boot; password validated ≥ 8 chars at scaffold time so an invalid value can't brick boot), and `--posthog` expresses keyless PostHog intent headlessly (the twin of ticking PostHog in the interactive multiselect — surfaces the connect step + hints, writes no env values).
  - **Agent runbook:** every scaffold's `CLAUDE.md` gains a "Zero to running (headless / agents)" section (bootstrap exit-code contract, first-admin semantics, background + `GET /v1/health` polling pattern, `--json` ops, PostHog without a browser via `POSTHOG_PERSONAL_API_KEY`); same runbook in the `hogsend-cli` skill's `setup-local` reference; docs get an agent quickstart.
  - **Loopback connect pre-creates a DISABLED placeholder destination.** Instead of skipping provisioning on a local instance, `connect posthog` now creates the PostHog destination disabled, pointing at `https://CHANGEME.yourdomain.com/...` — it exists and is inspectable in PostHog (filter, secret header, name) with zero failed deliveries; `--provision-only --url https://real` swaps the URL and enables it in one PATCH after deploy. The CLI now reports exactly what was created (destination id, created-vs-adopted, target URL, filter, auth, dashboard link) on every provision.
  - **Port resilience:** bootstrap remaps the app's own `PORT` (with `API_PUBLIC_URL` + `HOGSEND_API_URL` moving in lockstep) like it already did the infra ports — a busy 3002 no longer means EADDRINUSE on first `pnpm dev` or a CLI pointed at the foreign process that caused the remap.
  - **Verification:** the scaffold harness now asserts the admin boot-mint wire-up, the new flags' env writes, and flag-validation failures; a new `verify-headless.sh` E2E (nightly + on-demand `headless-e2e` workflow) proves the entire zero-TTY path against a real stack — bootstrap exit 0 → boot → healthy → the preset admin signs in → the minted admin key drives the CLI.
  - **release-doctor:** the "create-hogsend tracks the engine version line" invariant relaxes from exact-equality to same-minor — the template pins are carets, so scaffolder-only patch releases are legitimate (the strict check blocked the 0.45.1 publish and failed CI on every branch after it).

  (The whole engine line rides to keep versions uniform; this release also carries the previously-stranded bootstrap busy-port fix for create-hogsend.)

- 0fcbc67: Studio journey graph: resolve `Templates.X` / `Events.X` to their real values so email steps preview exactly and wait/digest nodes report live metrics.

  The graph is built from `runFn.toString()`, so a member expression like `Templates.DOCS_WELCOME` or `Events.NPS_SUBMITTED` only yields the identifier text — never the runtime value. Two problems followed. Email-template previews had to _guess_ the registry key, and silently failed for slash- or mixed-separator keys (`docs/welcome`, `docs/setup-offer`), falling back to only the templates a journey had actually sent — every other step showed "No sends recorded yet". Worse, an `Events.X` wait/digest node fell back to a positional `wait-event:<idx>` id marked unstable, which never matched the runtime `currentNodeId` (`wait-event:<resolvedValue>`), so that node silently showed zero live/failed counts.

  `createHogsendClient` gains an optional `journeyConstants: { templates, events }`: pass your `Templates`/`Events` `as const` maps and the graph builder resolves those member expressions to their real values before assigning ids — exact previews with no send data, and stable, join-safe `wait-event:<value>` / `digest:<value>` ids. Resolution is object-qualified (only the conventional `Templates`/`Events` bindings) so a colliding property name on an unrelated object can't resolve to the wrong value. When `journeyConstants` isn't wired, a separator-agnostic segment heuristic (`resolveTemplateKeyFromConst`, exported from `@hogsend/core`) still resolves send-node previews as a fallback.

### Patch Changes

- 5a9bb53: fix(admin): stop the Events feed duplicating a row per matching contact

  `GET /v1/admin/events` (and `/:id`) LEFT JOINed `user_events` → `contacts` on
  `external_id OR anonymous_id OR id`. Those three key namespaces are each
  partial-unique among live rows but NOT guaranteed disjoint _across_ contacts:
  when a mis-keyed emitter parks one contact's canonical key in a different
  contact's `anonymous_id`, the OR-join matches BOTH contacts and every event for
  that `user_id` renders twice — once per contact, with a different resolved
  `contactId`/`userEmail` on each copy — while the list `total` (an unjoined
  `count`) still says one. Replaced the bare join with a correlated `LATERAL`
  that picks exactly ONE live contact, ordered by the same precedence ingest
  resolves keys with (`external_id` > `anonymous_id` > `id`), so a row surfaces
  once and attributes to the canonical contact. Purely a read/display fix — no
  event was ever double-stored.

  The rest of the `@hogsend/*` line rides this patch to stay version-uniform.

- Updated dependencies [5a9bb53]
- Updated dependencies [4fbdab6]
- Updated dependencies [0fcbc67]
- Updated dependencies [0fcbc67]
  - @hogsend/attribution@0.46.0
  - @hogsend/core@0.46.0
  - @hogsend/db@0.46.0
  - @hogsend/email@0.46.0
  - @hogsend/plugin-posthog@0.46.0
  - @hogsend/plugin-resend@0.46.0
  - @hogsend/sms@0.46.0

## 0.45.0

### Minor Changes

- 314a7e6: feat: boot cleanly without email creds, and activate PostHog capture from the stored `hogsend connect posthog` credential
  - **No email provider ≠ boot crash.** When no provider is registered and none was explicitly requested (`EMAIL_PROVIDER` / `email.defaultProvider`), the container now boots with an inert stub (mirroring the SMS channel's operator-opt-in posture): Studio, ingest and non-email journeys all work, and each send fails per-call with an actionable message. Explicitly-requested provider ids still fail loud at boot (typo safety), as does an implicit default when other providers are registered. Fresh scaffolds no longer need a placeholder `RESEND_API_KEY` just to boot.
  - **Honest native-tracking warning.** The boot warning for providers whose open/click tracking is account-level (Resend) no longer claims the account "reports tracking ON" — it's a static capability, not a live probe — and now says what to actually do.
  - **`scopeGap` respects hierarchical scopes.** The connect-info advisory (`GET /v1/admin/analytics/connect-info`) treats a granted `X:write` as satisfying `X:read` (PostHog normalizes both-halves grants to write-only), so a fully-consented credential no longer reports a phantom gap.
  - **The persisted phc\_ is no longer dead weight.** `hogsend connect posthog` stores the discovered project API key in `provider_credentials` (kind `derived`), but nothing ever read it back at boot — outbound capture silently kept requiring a hand-pasted `POSTHOG_API_KEY`. The container now runs `activateStoredPosthogAnalytics` right after construction: when no analytics provider resolved and `POSTHOG_API_KEY` is unset, the PostHog provider is built from the stored credential (capture host derived from the stored private host, e.g. `eu.posthog.com` → `eu.i.posthog.com`) and activated — registry, `client.analytics`, the module singleton and the identity service all rebind. The PostHog path is now deploy → `hogsend connect posthog` → done, no keys pasted.

### Patch Changes

- Updated dependencies [314a7e6]
- Updated dependencies [314a7e6]
- Updated dependencies [314a7e6]
  - @hogsend/attribution@0.45.0
  - @hogsend/core@0.45.0
  - @hogsend/email@0.45.0
  - @hogsend/plugin-resend@0.45.0
  - @hogsend/sms@0.45.0
  - @hogsend/db@0.45.0
  - @hogsend/plugin-posthog@0.45.0

## 0.44.0

### Minor Changes

- b4669d8: `@hogsend/attribution` — the multi-model attribution engine (the piece the deals-for-leads shops don't have). Eight pure-function credit models over the contact's touchpoint path: first / last / last-non-direct (skips the form-submit goal line) / linear / time-decay (7d half-life default) / position-U (40-20-40) / position-W (first + lead + last anchors) / blended (mean of linear + time-decay + U). When a conversion point fires, the engine reads the touchpoint path inside the definition's `attributionWindowDays` (default 90) and persists EVERY model's allocation into the new `attribution_credits` ledger (weights sum to 1 per model; value = weight × conversion value, per currency; idempotent on (conversion, model, touchpoint)) — switching the reporting model is a WHERE clause, never a historical re-derivation. New `GET /v1/admin/attribution` serves the model × channel × currency rollup, and the Studio revenue dashboard gains an **Attribution** tab: per-channel credited revenue under a model picker plus the full model-comparison matrix — same conversions, eight opinions about who earned them.
- a2b49fd: Impact — journey & event attribution, influence, and incrementality (docs/attribution-impact-plan.md, Phases 1–5):
  - **Scope-dimensional credit**: `email_sends.campaign_id` (real column, backfilled from idempotency keys); journey/campaign scope stamped onto every touch event; `attribution_credits` gains journey/campaign/template/funnel columns with a pre-stamp fallback join; `ConversionMeta.scope` persisted and filterable; `GET /v1/admin/attribution` grows `groupBy=journey|campaign|template` plus credit filters; Studio gets a group-by picker and a journey-detail attributed-revenue card.
  - **Windows & honesty**: per-channel attribution windows on `defineConversion` (`windows: { email: days(5), … }`, forward-only); last-touch labeled as the incumbent-comparable headline; cross-scope overlap read-out (what single-credit reporting would double-count); the email click bus re-ingest is now bot-gated (SafeLinks-style scanner sweeps no longer mint touches or trigger journeys — stats writes unchanged).
  - **The non-monetary half**: `influenced` (model-invariant coverage, multi-counted by design) beside attributed; milestones documented as a convention; a first-reach `funnel_progress` reporting projection over event-native funnel transitions (per-contact per-stage timestamps, same gates as the deal mover); `GET /v1/admin/funnels/:id/progression` reports per-transition conversion + velocity with exposed-vs-unexposed splits, labeled correlational.
  - **Incrementality**: per-journey holdouts (`holdout: { percent }` on journey meta) — deterministic hash diversion in the enrollment guard chain, `held_out` state rows, `journey.heldout` spine + outbound events; `GET /v1/admin/journeys/:id/lift` with beta-binomial win probability, a 10-combined-conversion suppression floor, and a small-sample flag; optional global control group (`GLOBAL_CONTROL_PERCENT`) withholding non-transactional email/SMS sends with a `contact.control_group` marker; PostHog person-property fan-out for both.
  - **Day-one story**: `POST /v1/admin/attribution/backfill` + `hogsend attribution backfill` (idempotent history replay; guarded recompute); built-in zero-config `revenue` conversion (wildcard trigger, quote events excluded, opt-out via `HOGSEND_DEFAULT_REVENUE_CONVERSION=false`); attribution readiness rows on `GET /v1/admin/readiness`; the first-week guide at docs/conversions/impact.

  Migrations 0051–0055. New outbound events `journey.heldout` and `contact.control_group` (catalog + vendored copies updated).

- 0a1e2b7: Configurable pipeline ladder — the canonical deal funnel is now yours to define. `createHogsendClient({ crm: { stages: ["trial", "demo", { id: "poc", milestone: "quoted" }, { id: "won", milestone: "won" }] } })` replaces the built-in `lead → contacted → survey_booked → quoted → sold` wholesale: rank from array order, `"lost"` stays the implicit terminal, zero migration (only new stage events re-rank). Money milestones sit ON the stage entries (`milestone: "quoted" | "won"`); all-string arrays keep the legacy defaults (soldStage = last stage, quotedStage = a stage literally named `"quoted"`). The money-event NAMES stay stable across any ladder (`deal.quoted` = the designated money-signal stage, `deal.sold` = the designated realized stage), so journeys and conversion points never chase your naming. Stage maps are boot-validated against the configured ladder (a value outside it throws with the exact path). `@hogsend/core` gains `PipelineLadder` / `DEFAULT_PIPELINE_LADDER` / `normalizePipelineLadder` / `canonicalStageRank` (ladder-aware; a provider `won` status hint resolves to YOUR sold stage). Admin `GET /v1/admin/deals/stats` serves the ladder as `stageOrder`; Studio's Deals board and the contact `dealStage` filter render whatever ladder is configured.
- 55f7439: `defineFunnel` — funnels as a code-first, event-native primitive, plural. A funnel is authored like a journey: ordered `stages` entries (plain strings, or objects putting the semantics ON the stage — `{ id, on?, milestone? }`), where `milestone: "quoted" | "won"` picks which stages mint the money events (no `"won"` milestone = a non-monetary funnel that never mints), `on` declares the event trigger(s) that move a contact into the stage, and `lostOn` triggers the terminal. All-string `stages` keep the legacy money defaults (soldStage = last stage, quotedStage = a stage literally named `"quoted"`); any object entry makes milestones explicit-only. CRM traffic feeds a funnel via composable `bindings` built with `crmPipeline({ provider, pipeline, stages | resolve })` — the declarative `(provider, pipeline)` half is the funnel's traffic claim (exact pipeline beats provider-wide `"*"`; overlapping claims and duplicate ids throw at boot; a funnel's own `"*"` binding doubles as a per-stage fallback for its pipeline-specific maps), and the `resolve` callback form is the escape hatch plugins wrap to own their CRM-speak (outputs runtime-validated; throws are contained). `sources` on the funnel is the ingest-source trust allowlist (mirrors `defineConversion.sources`; browser `inapp` denied by default). Register many via `createHogsendClient({ funnels })`. Deals gain `funnel_id` (nullable, healed on next stage event); `funnel.stage_changed` and the money events carry `funnel_id` as a property so conversion points and journeys scope per funnel via `where` — the money-event NAMES stay stable per funnel-designated milestones. The `crm.{stages,stageMaps}` shorthand is sugar for a single `"default"` funnel (its `stages` accepts the same entries; the standalone `quotedStage`/`soldStage` options are replaced by milestones). Admin deals list/stats/timeseries take a `funnel` param (the default funnel also matches pre-funnel null rows); stats serve the funnel catalog and per-funnel `stageOrder`/`reached`; Studio's revenue dashboard gets a funnel switcher.
- 5949f25: Event-native funnels — deals move on YOUR events, CRM demoted to one optional producer. A stage entry's `on` trigger(s) (`{ id: "subscribed", on: "subscription.created", milestone: "won" }`, with the journey-style `where` builder and a `sources` trust allowlist that denies browser `inapp` events by default) move the contact's open deal in that funnel: an open CRM-born row is moved in place, no deal yet mints a synthetic `provider: "events"` row (zero migration; `deal_id` event property for explicit multi-deal; a closed deal holds — re-entry is deferred, not destructive), `lostOn` only ever closes an existing deal. Money milestones ride projection freshness — whichever producer reaches quoted/won first mints `deal.quoted`/`deal.sold` once per deal ever (source `"funnel"` from event triggers, `"crm"` from the CRM sink) — and a CRM leg seeing a native deal id for the first time ADOPTS the contact's open event-minted row (the implicit single-deal row; `deal_id`-addressed rows stay separate by design) instead of shadowing it, so the "event opens it, CRM closes it" hybrid flow works both ways. Machinery event names renamed while unreleased: `crm.stage_changed` → `funnel.stage_changed`, `crm.deal_quoted` → `deal.quoted`, `crm.deal_sold` → `deal.sold` (outbound catalog + vendored CLI/client copies in lockstep); `deal.`/`funnel.` join the reserved namespaces (semantic links/blueprints reject them — a consumer-authored `deal.sold` would forge revenue). Revenue rollups exclude milestone-trigger events' raw values (the mint carries the money — one sale counts once), and contact merges now re-point `deals`/`crm_links` onto the survivor (previously a merged contact's open deal was orphaned and a duplicate deal cycle could mint twice).
- ea059c5: Restrict the template test-send route to verified operator/team addresses.

  `POST /v1/admin/templates/{key}/send-test` (and the `@hogsend/mcp`
  `send_test_email` tool that wraps it) is reachable only with a `full-admin`
  key and sends with preference checks skipped. It previously accepted an
  arbitrary `to`, so a prompt-injected agent driving the MCP server could deliver
  a registered template — with attacker-controlled props — to any inbox,
  including suppressed recipients. The recipient is now bounded in the route
  handler — so it applies to the `send_test_email` tool and any other caller of
  this route — to the admin team: a row in the `user` table, or
  `HOGSEND_TEST_EMAIL` / `STUDIO_ADMIN_EMAIL`. Any other address returns `403`.
  A test send can now only ever reach your own team, never an arbitrary recipient.

- 820cceb: The revenue spine: first-class value on events, ad-click attribution capture, lead intake, a CRM deals ledger, conversion points, and server-side ad-platform feedback.
  - **Value on events**: `user_events` gains first-class `value numeric(14,2)` + `currency char(3)` — settable via `POST /v1/events`, `@hogsend/client` (`events.send({ value, currency })`), and `@hogsend/js` (`capture(name, props, { value, currency })`). Malformed money is dropped at ingest; every rollup is per-currency, never cross-summed. The analytics mirror forwards both.
  - **Ad-click attribution capture** (`@hogsend/js`): attributed landings (allowlisted click IDs — `fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `msclkid`, `li_fat_id`, `twclid`, `rdt_cid`, `epik`, `sccid` — or `utm_*`) auto-fire **`campaign.arrived`** with a sessionStorage + server-idempotency dedup guard, persist the set as last-touch, and expose `getAttributionFields()` for form hidden fields. `@hogsend/core` ships the canonical click-ID allowlist and touchpoint event classifier.
  - **Lead intake**: `buildLeadSubmission` (`@hogsend/core`) normalizes any form vendor's webhook into the canonical **`lead.submitted`** event — `hs_anonymous_id` hidden-field identity stitching (browser session + ad clicks + lead land on ONE contact), first-class value passthrough, `submission_id` retry dedup.
  - **CRM deals ledger**: the `CrmProvider` contract (`defineCrmProvider`) with per-provider stage maps onto canonical stages (`lead → contacted → survey_booked → quoted → sold`, plus `lost`); webhooks at `POST /v1/webhooks/crm/:providerId` plus a 10-minute reconciliation poll; a **monotonic deals projection** (late webhooks never regress `sold`; `lost` never overwrites `sold`) minting once-per-deal-per-stage money events **`deal.quoted`** / **`deal.sold`** (+ `funnel.stage_changed`) on the outbound catalog; `crm_links` alias identity so email-less CRM webhooks still resolve the right contact. Reference providers for GoHighLevel, Attio, and HubSpot live in-repo (unpublished).
  - **Conversion points**: `defineConversion` — declare WHICH events count as valued conversions (condition `where` sees the first-class `value`, so "quotes over £10k" works), with a forged-value guard (browser/`pk_` events rejected by default), three value sources (event / fixed / property), and recorded-once semantics (unique on definition + event row).
  - **Conversion destinations**: `defineConversionDestination` + a durable dispatch pipeline — per-destination rows unique on (destination, event_id), a retrying Hatchet task, deterministic `event_id = sha256(contact:definition:eventRow)`, and click-evidence recovery (the contact's latest `campaign.arrived` at-or-before the conversion). New **`@hogsend/plugin-meta-capi`**: Meta Conversions API destination with per-Meta-spec hashing, `fbc` reconstructed from the real stored click (never fabricated), `action_source: system_generated`, and per-definition event naming for Conversion Leads funnel stages.
  - **Admin + Studio revenue surfaces**: `GET /v1/admin/deals` + `/stats` (per-currency sold 30d/lifetime, open pipeline, AOV, avg time-to-close); contacts list gains `minRevenue` + `dealStage` long-tail filters and a per-contact revenue rollup; Studio ships a **Deals** pipeline board with revenue stats and the new contact value filters.

- 13dfcba: Studio revenue dashboard + conversion delivery visibility. The Deals page is rebuilt to survive a thousand deals: a TRUE reached-stage pipeline funnel (deals that got to each stage or beyond, with drop-off percentages — not current-position counts), a multi-metric 60-day chart (sold revenue per currency / deals sold / quotes issued / new deals), and sortable, column-configurable, paginated tables for both deals and **conversions** — the conversions tab shows every fired conversion point with per-destination delivery state (delivered/pending/failed chips + attempt counts + the platform error on hover) and a destination health strip, answering "did Meta actually receive the sale?". Contacts in both tables click through to the full contact drawer (timeline, revenue, preferences). New admin endpoints: `GET /v1/admin/conversions` (+ `/stats`) and `GET /v1/admin/deals/timeseries`; the deals list gains `search` (LIKE-escaped email match) and whitelisted `sort`/`dir`; deals stats gain `reached` funnel counts. Day bucketing is forced to UTC so chart keys are timezone-independent. Ladders where `quotedStage === soldStage` now throw at boot (one stage can't mint both money events). Also fixes the shared BarChart primitive, whose bars collapsed to zero height everywhere (flex `items-end` left columns auto-height, so percentage heights resolved against nothing).

### Patch Changes

- 1f72740: Attribution coverage: `GET /v1/admin/attribution` now returns per-currency `totals` (fired vs attributed conversion value and counts), and the Studio Attribution tab shows an explicit Unattributed bar, a coverage line, and a conversion-point scope select — so the tab's numbers reconcile with the revenue cards instead of silently omitting conversions that had no touchpoint path.
- Updated dependencies [b4669d8]
- Updated dependencies [a2b49fd]
- Updated dependencies [0a1e2b7]
- Updated dependencies [55f7439]
- Updated dependencies [5949f25]
- Updated dependencies [820cceb]
- Updated dependencies [13dfcba]
  - @hogsend/attribution@0.44.0
  - @hogsend/db@0.44.0
  - @hogsend/core@0.44.0
  - @hogsend/email@0.44.0
  - @hogsend/plugin-posthog@0.44.0
  - @hogsend/plugin-resend@0.44.0
  - @hogsend/sms@0.44.0

## 0.43.0

### Minor Changes

- 45e2188: First-class SMS channel, mirroring the email architecture.
  - New `SmsProvider` contract in `@hogsend/core` (`defineSmsProvider`) — a dumb plain-text `send` + normalized-webhook (`SmsEvent`) wire; all preference/suppression/render/STOP logic lives in the engine.
  - New `@hogsend/sms` package: SMS templates authored as React components rendered to plain text (`renderSmsToText`), an augmentable `SmsTemplateRegistryMap`, and a GSM-7/UCS-2 segment counter.
  - New `@hogsend/plugin-twilio` (reference provider): send with retry + Twilio error classification, and `X-Twilio-Signature` webhook verification + inbound normalization. Opt-in via `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN` + a sender; with no provider configured the SMS service is an inert stub and `sendSms` throws, so existing deploys are unaffected.
  - Engine: `SmsProviderRegistry`, env preset, the engine-owned `createTrackedSmsSender` (idempotency short-circuit with stored-body replay, suppression/consent gate, SMS frequency cap, journey `meta.suppress` min-gap, link rewrite, STOP footer, deploy-coherent test-mode redirect), a replay-safe `sendSms()` for journeys (disjoint `smsSend` key kind; auto-attributes `journeyStateId` from the boundary; passes the pipeline verdict through), `POST /v1/webhooks/sms/:providerId` (guarded-monotonic delivery-status callbacks + inbound STOP/START/HELP), `ctx.history.sms`, and `sms.sent`/`sms.delivered`/`sms.failed`/`sms.clicked` on the outbound catalog.
  - **Explicit consent (TCPA)**: the `sms` channel is opt-in (`defaultOptIn: false`, not configurable) — a marketing send needs an explicit `categories.sms === true` grant (`POST /v1/lists/sms/subscribe`, SDK, preference center) or phone-track consent (inbound START), else it fails closed (`no_consent`). Transactional sends bypass only the consent+topic gates — never the phone STOP list or `unsubscribed_all`. Every genuine grant emits the new **`contact.subscribed`** outbound event (the opt-in mirror of `contact.unsubscribed`) with `source` provenance.
  - **First-party SMS link tracking** (on by default): bare URLs in rendered bodies become `<host>/s/<code>` short links (8-char GSM-7-safe codes; `SMS_LINK_HOST` for a branded short domain, falling back to `API_PUBLIC_URL`; `SMS_LINK_TRACKING=false` disables) riding the existing `tracked_links` → `link_clicks` click spine — per-hit `sms.clicked` outbound, first-touch `sms_sends.clicked_at`, and the `sms.link_clicked` bus event for journeys (unfurl-bot-gated). The tracked rows commit in the same transaction as the send row, and crash replays reuse the stored body, so a code on the wire always resolves.
  - DB: `sms_sends` (+ `clicked_at`), `sms_suppressions` (tri-state: active STOP / express phone consent / none), a `contacts.phone` identity column, and `tracked_links.sms_send_id` + `short_code`.
  - Full TCPA/CTIA opt-out: an inbound STOP (whole-message or leading keyword, so "STOP texting me" counts) suppresses the phone in both the phone-keyed `sms_suppressions` table and the `sms` channel category on `email_preferences` (emitting `contact.unsubscribed`); START grants/resubscribes (emitting `contact.subscribed`).
  - The outbound catalog grows to 21 events (`contact.subscribed`, `sms.sent`, `sms.delivered`, `sms.failed`, `sms.clicked`); the `@hogsend/client` event union also picks up the previously-missing `link.clicked`/`link.arrived`.

### Patch Changes

- Updated dependencies [45e2188]
  - @hogsend/core@0.43.0
  - @hogsend/email@0.43.0
  - @hogsend/db@0.43.0
  - @hogsend/plugin-posthog@0.43.0
  - @hogsend/plugin-resend@0.43.0
  - @hogsend/sms@0.43.0

## 0.42.0

### Minor Changes

- d7328a3: Journey Blueprints hardening across the save path, interpreter, promote-to-code generator, and Studio.

  Engine + core:
  - Blueprint `triggerEvent` and trigger-node events now reject reserved engine namespaces (`email`/`journey`/`bucket`/`contact`, both `.` and `:` forms) at save time (structured `reserved_event` issue, 422) and at execution time for pre-existing rows. The canonical `RESERVED_EVENT_NAME_RE` / `isReservedEventName` now live in `@hogsend/core` and are reused by semantic-link tracking.
  - `entryPeriod` must be a positive duration — `{}` and zero-valued shapes (`{hours: 0}`) are rejected instead of silently degrading `once_per_period` to unlimited.
  - Enable/update/promote races closed with guarded conditional writes: a promoted blueprint can no longer be re-enabled or edited by a racing request (`promoted`, 409), concurrent graph edits resolve to exactly one winner (`version_conflict`, 409), and graph edits serialize against new enrollments via a transaction-scoped advisory lock taken on both sides — closing the count-vs-insert window that could desync a suspended run's replay journal.
  - A replayed blueprint run whose row was deleted or whose stored graph no longer validates now fails the recovered enrollment (guarded, with `journey:failed` side effects) instead of stranding it in `waiting`/`active` forever.
  - New `ctx.exit(reason?)` journey primitive: terminate an enrollment as `exited` (no `journey:completed`/`journey:failed`). The blueprint interpreter's `end-exited` node and promoted code share this one mechanism.
  - MCP blueprint tools: `createdBy` is bound at mount time and removed from tool input — agent input can no longer attribute a blueprint to someone else.

  CLI (`hogsend blueprints promote`):
  - Generated code is now faithful to the interpreter: `end-exited` emits `ctx.exit()`, `end-failed` throws, every send/trigger/connector carries `idempotencyLabel` (author label or node id), sends pass `props: user.properties`, triggers pass `userEmail`, and decision verdicts are frozen via `ctx.once` with the interpreter's key shape.
  - Blueprint-controlled strings interpolated into generated comments are sanitized (`*/` and line terminators neutralized) so a hostile node id or condition value cannot escape comment syntax.
  - `--journey-id` that renames the journey away from the blueprint id now requires `--allow-reenrollment`, since the rename discards `entryLimit` history and re-enrolls prior completers.

  Studio:
  - The Journeys list pages through all blueprints instead of silently truncating at 100, with an explicit indicator if the cap is hit.

- 6e17712: Promote a Journey Blueprint to a code-first `defineJourney()` file.
  - New `hogsend blueprints promote [id...]` CLI command — generates a `defineJourney()` TypeScript file from one or more blueprints, registers it in `src/journeys/index.ts` on a fresh git branch, prints the staged diff, and — after confirmation — marks each blueprint promoted. Never commits or pushes. `hogsend blueprints list` shows every blueprint's status, trigger, and promotion state.
  - New engine capability backing it: `POST /v1/admin/blueprints/{id}/promote` stamps `promotedAt`/`promotedToJourneyId` and disables the blueprint in one update. A promoted blueprint is now frozen — `PATCH` and `enable` both refuse it (409), closing a gap where a promoted blueprint's graph could previously still be edited or re-enabled out from under the generated code.

- 01ac1f3: Journey Blueprints example content for scaffolded apps.
  - New vendored skill `hogsend-authoring-journey-blueprints` (`packages/cli/skills/`, synced into every scaffold's `.claude/skills/`) — teaches an agent how to create/validate/enable a blueprint via the MCP tools, with the full node/edge vocabulary reference (and what's excluded from v1: `digest`/`sleepUntil`/`capture`/`unknown`).
  - New `pnpm seed:example-blueprint` script in the scaffold — seeds one example Journey Blueprint (a JSON-authored companion to the `welcome` code journey, same primitives) so a fresh app has one to look at in Studio → Journeys immediately, without needing an agent/API call first.

- df76ac6: Fix `hogsend upgrade` breaking existing consumers' type-checking after a new engine dependency ships.

  `@hogsend/engine` ships raw `.ts` source (no build step), so a consumer's own `tsc` type-checks engine's source directly against whatever is in the consumer's `node_modules`. `@types/qrcode` and `@types/papaparse` were declared in the engine's `devDependencies` — which never propagate to consumers — instead of `dependencies`. Any consumer scaffolded before the vanity-links/QR feature (#385) landed hit a `TS7016` on `qrcode` the moment `hogsend upgrade` bumped them past 0.40.0, even though `check-types`/build succeeded in this repo.

  Moved both `@types/*` packages to `dependencies` so they install transitively for every consumer, old and new, regardless of whether `hogsend upgrade` or a fresh `create-hogsend` scaffold picked them up.

- 57e6272: New `@hogsend/mcp` package — a distributable Model Context Protocol server for a running Hogsend instance.
  - New publishable `@hogsend/mcp` package with two transports over one tool implementation: **stdio** (`npx @hogsend/mcp`, for Claude Desktop / Cursor / any local client) and **Streamable HTTP** — a consumer-mounted route (`mcpRoutes()` passed to `createApp`'s `routes` option) served at `POST /v1/mcp` for claude.ai connectors. The hosted route is admin-gated by the engine's existing `requireAdmin` and runs each tool call in-process with the caller's own credential, so there is no new engine dep and no parallel auth path.
  - Surface: three tools (`manage_blueprint` — create/update/validate/enable/disable Journey Blueprints; `hogsend_report` — a read-only health report with severity-ranked findings across the health/blueprints/journeys/deliverability/catalog scopes; `send_test_email`), the `hogsend://blueprint-authoring-guide` resource, and the `find_and_fix_bottleneck` prompt.
  - Engine changes backing it: new `GET /v1/admin/api-keys/self` (returns the calling credential's identity) and `GET /v1/admin/events/names` read routes, `requireAdmin` exported from the engine barrel, the blueprint authoring-guide extracted into a shared env-free `@hogsend/engine/mcp/authoring-guide` export, blueprint `409` conflict bodies now carry a machine-readable `code`, and stricter `entryPeriod` / `within` schema validation.

### Patch Changes

- Updated dependencies [d7328a3]
- Updated dependencies [6e17712]
- Updated dependencies [01ac1f3]
- Updated dependencies [df76ac6]
- Updated dependencies [57e6272]
  - @hogsend/core@0.42.0
  - @hogsend/email@0.42.0
  - @hogsend/db@0.42.0
  - @hogsend/plugin-posthog@0.42.0
  - @hogsend/plugin-resend@0.42.0

## 0.41.0

### Minor Changes

- a9d2b9d: Multi-step campaigns: email waves (phase 1 of `docs/campaign-steps-spec.md`).

  A journey runs code per person; a campaign runs waves per audience. Campaign steps are data, executed as set operations over the audience — a 3-step campaign to 100k people costs ~3 durable runs, not 100k.
  - **Steps authoring** — `defineCampaign({ steps: [...] })` with `step.send({ template, props?, subject?, from?, where? })` and `step.wait(duration)` (exported from `@hogsend/engine`). The legacy single-template form is unchanged and compiles to one send step. Validation at definition time: 1–10 steps, first must be a send, no trailing wait, waits ≥ 5 minutes, `where` only on send steps after the first, and every `where` condition must be one the wave runtime can compile to bulk SQL (`property`/`composite`/event-`count` are rejected at deploy, not mid-campaign).
  - **Cohort builder** — `where: (c) => [c.notOpened(), c.notFiredEvent(Events.X)]` with `opened`/`notOpened`/`clicked`/`notClicked(template?)` (first-party engagement over THIS campaign's prior sends), `firedEvent`/`notFiredEvent(event)` (since the campaign started), `linked`/`notLinked(connector)` (v1: `"discord"` via `contacts.discordId`). Conditions normalize to plain `ConditionEval` data at definition time; new core condition type `channel_identity`.
  - **Wave runtime** — the audience is resolved once and anchored into the new `campaign_recipients` cohort ledger at wave 0; later waves qualify from the cohort ∩ the step's conditions ∩ a fresh suppression/unsubscribe/erased-contact re-check (suppression is never snapshotted). Waits park the row in the new non-terminal `waiting` status (`nextStepAt`, punctual scheduled resume + reaper backstop, mirror early-fire guard). Multi-step sends carry step-scoped idempotency keys `campaign:<id>:<step>:<email>`; single-step campaigns keep the legacy key byte-for-byte. Crash/retry resumes at `currentStep` with counts seeded from a wave-boundary snapshot — no double-sends, no double-counting. Cancel works from `waiting` too. DB migration 0037.
  - **Stats + Studio** — `GET /v1/admin/campaigns/:id/stats` gains a per-step breakdown; campaign responses gain `steps`/`currentStep`/`nextStepAt`. The Studio campaign detail page renders a per-step funnel (condition chips, wait separators, current-step highlight) and a `waiting` chip with a next-wave countdown.

  `POST /v1/campaigns` is unchanged (single-template; API/Studio multi-step authoring is a later phase). Channel steps (`step.discord.post`/`.dm`) and timezone-bucketed local-time delivery are phases 2–3 of the spec.

- a8b31e2: Channel-granular recipient preferences, enforced automatically on every send path — and the shipped `<PreferenceCenter>` now renders them. Zero migrations: channels are lists.
  - **Channels are auto-registered opt-out lists** (`kind: "channel"` on `ListMeta`): `in_app` (the notification feed) plus one per connector that exposes member-directed actions (`telegram`, `discord`). They live in the same `email_preferences.categories` key namespace and are managed through the existing `GET /v1/lists` + `POST /v1/lists/:id/(un)subscribe` endpoints. Polarity is identical to the old unknown-key fallback, so existing data behaves exactly as before. `in_app` is now a reserved `defineList` id, and a user list id colliding with a channel id throws at boot.
  - **Member-directed connector actions are preference-gated** — Discord `dmMember`, Telegram `dm`/`sendMessage` now check the resolved recipient's `unsubscribedAll` + channel list BEFORE the plugin runs, returning a typed `ConnectorActionSkipped` (guard: `isConnectorActionSkipped`) instead of sending. The verdict is recorded in the durable journal and replays verbatim. A ref that resolves no contact (raw platform id, group chat) has no preference surface and proceeds. Ops actions (roles, broadcasts, mentions, channel messages) are never gated. Namespaced refs (`telegram:<chatId>`) additionally resolve contacts via their `properties.<ns>` platform metadata, so a Telegram identity linked onto an already-identified contact still gates.
  - **Feed preference check is now replay-safe and multi-row aware.** The `in_app` gate previously ran before the durable idempotency key was registered — a preference flip between run and replay shifted the positional journal and killed the run. The verdict now lives inside the recorded closure. The read also aggregates ALL `email_preferences` rows (matching the email path), so an unsubscribe imported as an `(email, email)` row suppresses the feed too — a deliberate, suppression-conservative fix.
  - **`defineJourney` meta gains `category`** — stamps this journey's `sendEmail` sends in place of the built-in `journey` category, giving per-journey topic granularity through the existing enforcement. Validated fail-closed at boot (unknown → throw; a channel list → throw; an `ENABLED_LISTS`-excluded opt-in list → throw). Campaigns likewise reject channel lists as audiences.
  - **New public write `POST /v1/lists/preferences`** sets the global master `unsubscribedAll` behind the same publishable identity gate as list writes; `GET /v1/lists` items carry `kind`; new `GET /v1/admin/lists` exposes the registry to Studio; the hosted preference page sections Channels above Email topics (byte-identical on channel-less engines).
  - **`@hogsend/js` / `@hogsend/react`**: `ListSummary.kind?`, `preferences().setUnsubscribedAll()`, `ALL_EMAILS_CATEGORY` (`"$all"`) sentinel on `inapp.preference_changed`; `usePreferences().setUnsubscribedAll`; `<PreferenceCenter>` auto-sections into Channels (with a synthetic Email master row) and Topics when the catalog carries channel kinds — flat and matrix modes render byte-identically to before, so existing consumers need zero changes. New props `layout`, `emailToggle`, `sectionLabels`; new `section`/`sectionHeader` classNames; new `data-sectioned`/`data-section`/`data-kind` attributes.
  - **Studio**: the contact drawer gains Channels/Topics preference toggles (email master included) over the new admin lists endpoint.

- ed0351c: Digest and throttle land as journey primitives — the "14 events fired, we emailed the user 14 times" class of problem ends here.
  - **`ctx.digest({ window, event?, where?, maxEvents?, lookback?, label? })`** — aggregate a burst of events into ONE execution. The first event enrolls the journey; every same-named event landing during the window is absorbed by the active-enrollment guard (stored in `user_events`, spawning no run) and collected at flush. The window deadline and the flushed result are recorded set-once in the journey state row, so a replay-from-top returns the verbatim same event set on ANY engine — even if backfilled events land inside the closed window afterwards. The scan applies the journey's `trigger.where` by default, excludes Studio debug events, re-verifies rows against the strict condition engine, and orders deterministically. Windows go up to 720h and are never tier-gated. "Batch" is deliberately not a primitive: `Object.groupBy(digest.events, …)` in plain TypeScript is the batch recipe, documented in the journeys guide.
  - **`ctx.throttle({ limit, window, category?, label? })`** — an advisory "has this user had too many emails already?" branch. Counts the recipient's windowed non-failed `email_sends` (the same count the mailer-level frequency cap enforces on) and RECORDS the verdict set-once per site, so a replay branches identically even though the run's own send has since landed in the counting window. The client-level `frequencyCap` remains the hard send-time backstop.
  - **`JourneyMeta.suppress` is now enforced.** It was documented ("minimum time between sends within this journey") but read by nothing. The tracked mailer now skips a journey-bound send (`journey_suppressed`, no provider call, no row) when a non-failed send for the same journey and recipient exists inside the suppress window, across all enrollments; the verdict is recorded for replay stability. Zero disables; transactional and non-journey sends are untouched.
  - **Enrollment burst hardening** — two near-simultaneous first events racing enrollment no longer surface the loser as a failed Hatchet run: the insert carries `ON CONFLICT` against the live-enrollment partial unique index and folds to the `already_active` skip.
  - **Stranded-waiting detection** — check-alerts now flags `waiting` journey states whose `wait_deadline` or un-flushed digest deadline is more than an hour past due, with an operator hint: such a row silently absorbs every future trigger event for that user+journey until repaired.
  - **Studio** — journeys using `ctx.digest` render a digest node in the flow graph (`ctx.throttle` is a decision input, not a node).
  - **Foundation** — `ctx.once`'s durable record-once write is now SQL-level first-writer-wins with a read-back, shared by the new primitives via the exported `recordOnce`/`peekRecord`; reserved context namespaces `__digest__`/`__throttle__` join `__once__`.
  - **Durable sleeps/timeouts normalized to whole-seconds durations** — `ctx.sleep`/`ctx.sleepUntil`/`ctx.digest` and the `waitForEvent` timeout branches now pass Hatchet a single-unit whole-seconds Go string (`"120s"`) instead of a millisecond number. The SDK renders a raw ms number as a multi-unit string (`"1m59s"`) that some hatchet-lite versions silently fail to honor as a durable sleep condition — the wait resolves instantly with an empty match. This also fixes latent instant-fire on `ctx.sleepUntil` and the `waitForEvent` timeout branch for any non-whole-hour duration.
  - **Graceful worker shutdown no longer marks in-flight waiting journeys as failed** — a SIGTERM/`worker.stop()` aborts suspended durable runs so Hatchet can REASSIGN them; the abort surfaced as a journey failure (row → `failed` + `journey:failed`), permanently poisoning the enrollment so the re-dispatched run found a terminal row and never resumed. The engine now detects the SDK abort (by error name/code + the aborted signal) and, when the row is still `waiting`/`active`, leaves it untouched and rethrows — so recovery-first resumes the recorded window after restart. Enrollments now survive a redeploy mid-wait (any `ctx.sleep`/`waitForEvent`/digest window). Pre-existing bug, maximally exposed by digest's long in-process waits.

- 398ebf0: Journey Blueprints — JSON-authored journeys, DB-stored, worker-executed. Same worker, same durable primitives (`ctx.sleep`/`ctx.waitForEvent`/`sendEmail`/`ctx.trigger`) as a code `defineJourney`, but stored as a row instead of committed code — an agent or admin can create and run a lifecycle automation without a PR.
  - **New `journey_blueprints` table** (migration `0044`): `id` (= the graph's `journeyId`), `status` (`draft`/`enabled`/`disabled`), `version`, `triggerEvent`/`triggerWhere`, `entryLimit`/`entryPeriod`, `exitOn`, `suppress`, `graph` (jsonb), `source` (`mcp`/`studio`/`api`), `createdBy`, `promotedAt`/`promotedToJourneyId`.
  - **Execution-tier graph validation** (`blueprintGraphSchema`, `@hogsend/core`) — a stricter profile of the existing `JourneyGraph` IR (acyclic, no `unknown`/`digest`/`sleepUntil`/`capture` nodes, resolved conditions), layered with engine-side template/connector registry checks. Every write path runs through one `validateBlueprintGraphForSave` — an invalid graph is never saved.
  - **One generic `journeyBlueprintInterpreter` Hatchet task** walks a blueprint's graph using the SAME primitives a code journey calls, so replay-safety and exactly-once sends needed zero new engine work. Dispatch-at-ingest (`checkBlueprintTriggers`) routes matching events to it without a worker redeploy.
  - **Admin CRUD + lifecycle API** (`/v1/admin/blueprints/*`): create/list/get/patch, a dry-run `/validate` (and per-blueprint `/:id/validate`), `/enable`/`/disable`. A graph-changing edit is rejected (409) while the blueprint has any active/waiting enrollment — Hatchet's durable sleep/wait primitives are matched positionally on replay, so changing the node sequence out from under a suspended run could desync it.
  - **Agent-facing MCP tool set** (`create_journey_blueprint`, `update_journey_blueprint`, `validate_journey_blueprint`, `enable_journey_blueprint`, `disable_journey_blueprint`, `list_email_templates`, `list_events`) over the same service layer the HTTP routes use — no parallel auth or storage path.
  - No forced approval gate: a blueprint can be created already `enabled`. Studio gives post-hoc oversight (visible immediately, `createdBy` provenance, instant disable), not a pre-send review step.

- 398ebf0: Journey Blueprints are now visible in Studio, colocated with code-defined journeys.
  - The `/journeys` list merges in blueprint rows alongside `defineJourney` journeys — a Kind badge (Code/Blueprint) tells them apart, and blueprint rows carry their own three-state status (draft/enabled/disabled).
  - A new blueprint detail page renders the same flow-graph view as a code journey — a blueprint's `GET /:id/graph` is byte-identical in shape to the code-journey route, so the existing renderer needed no changes, plus a definition card and a recent-instances table.
  - View + enable/disable only for now — blueprints are still authored via MCP or the admin API, not from Studio (no visual graph editor yet).

  No migrations; API changes are additive.

- 3bc1b2a: Studio campaign detail pages at journey-page fidelity.

  **Campaign detail view.** Campaigns rows now click through to `/studio/campaigns/:id` — the broadcast sibling of the journey detail page. The page leads with a lifecycle band in the flow view's node-card language (created → scheduled → sending → terminal; the live stage carries a pulsing "now" chip, a `sent/total` counter, and a progress bar; stages that never happened render dashed), then a Definition card (audience, template, subject/from overrides, schedule), a Delivery funnel (recipients → sent → delivered → opened → clicked with per-stage drop badges, plus a skipped/failed/bounced/complained strip), the template's engagement row with an inline preview, and a per-recipient sends browser (cumulative Opened/Clicked/Bounced/Failed chips) that opens the shared send-detail drawer. In-flight campaigns poll every 4s so a live blast visibly advances; cancel (with the same chunk-boundary confirm copy) is available from both the list and the detail header.

  **New admin surfaces backing the page.** `GET /v1/admin/campaigns/:id/stats` aggregates post-dispatch engagement (delivered/opened/clicked/bounced/complained/failed + `lastSentAt`) from the campaign's `email_sends` rows, attributed via the deterministic `campaign:<id>:<email>` idempotency key — now minted and matched through one shared `campaignSendKey`/`campaignSendKeyPattern` helper so the format can't drift. `GET /v1/admin/emails` accepts `campaignId` to list one campaign's sends (composes with the existing status/engagement filters). Campaign responses (data plane + admin) additionally carry the per-campaign `subject` and `fromEmail` overrides.

  **Shared crimzon primitives.** The funnel stage-strip geometry (`FunnelStages`/`FunnelNotes`) and the sandboxed `TemplatePreviewFrame` are extracted into shared Studio components; the journey funnel and journey email card now render through them, so journey and campaign pages speak one visual language.

  No migrations; API changes are additive.

- d549293: Vanity slugs and QR codes on managed links.

  **Vanity slugs.** A managed link can now carry an operator-chosen slug — `/l/black-friday` — layered over the UUID short URL. Slugs are 1–64 chars of `[a-z0-9-]` (no leading/trailing hyphen), normalized lowercase at every write, and unique per instance (`links.slug`, migration `0037`). Mint one with `mintLink({ slug })` or `POST /v1/admin/links { slug }` (409 when taken); `PATCH` sets, replaces, or clears it (`slug: null` frees it for reuse). The new root-mounted `GET /l/:slug` redirect resolves the link's canonical tracked row and runs the exact same click pipeline as `/v1/t/c/:id` — same `link_clicks` row, same counters, same `link.clicked` events — so counts never split by entry path. Archived links keep resolving (matching UUID-redirect behavior); clearing the slug is the explicit kill switch. The Studio Links view grows a slug field on create/edit with inline conflict handling and shows the copyable `/l/…` short link.

  **QR codes.** Every managed link can render a QR code: `GET /v1/admin/links/:id/qr?format=svg|png&size=64..2048&transparent=true|false` (admin-authed; `transparent` renders a transparent background in both formats, for print/overlay). The code encodes the link's durable scan URL — a second `tracked_links` row (`source: "qr"`, lazily minted, race-safe via a partial unique index, migration `0038`) — never the vanity slug, so printed codes survive slug changes AND destination re-targets (`PATCH` updates the scan row alongside the canonical row). Scans are counted separately: link responses now carry `scanCount` (QR-only subtotal) next to `clickCount` (all-paths total), and `source: "qr"` rides the existing `link.clicked` outbound payload.

  **Print-first QR codes with per-destination stats.** Every `link_clicks` row now stamps `destination_url` — the redirect target that was live when that hit landed — so after a re-target, each destination keeps its own numbers: `GET /v1/admin/links/:id` returns a `destinations` array (`url`, `clicks`, `scans`, `firstAt`, `lastAt`; pre-feature rows bucket as `url: null`). Links gain a nullable `description` (mint + PATCH + responses) for telling printed codes apart in bulk, and `GET /v1/admin/links?hasQr=true` filters to links whose QR scan row exists. Studio gains a **QR codes** view over that lens — "New QR code" mints from destination + label + description, and the shared QR dialog adds inline re-targeting, the per-destination breakdown, and a split-button export (PNG / transparent PNG / SVG; the journeys `SplitButton` is now a shared `@hogsend/studio` UI primitive).

  **Arrival attribution — "did a known user scan this?"** Opt-in per link (`appendRef`, default false), the redirect appends `hs_ref=<hit id>` to the destination (same URL-build pass as `hs_t`); the landing page reports the visitor back to the new unauthenticated `POST /v1/t/arrive`. Identity is evidence-based and mirrors the existing trust model exactly: a `userToken` proves a userId (`visitor_kind: "token"` — a known contact); a raw anon id is provenance-only, collision-checked against identified contacts before stamping and ingested under `restrictToAnonymous`; a bare asserted email/userId isn't in the schema. The hit row is stamped first-write-wins (replays re-run ingest from the stamped identity via `idempotencyKey link:arrived:<ref>` — self-healing, never re-attribution), and a new **`link.arrived`** event (16th catalog member; bus + outbound) fires with the visitor's identity — trigger journeys on it, filtered by `linkId`/`campaign`/`source: "qr"`. Every outcome answers `200 {"ok":true}` (no contact-existence oracle). Link detail gains `arrivalCount`/`identifiedArrivalCount` + stamp fields on `clicks[]`; Studio gets the "Append arrival ref" toggle (QR create defaults ON) and known-contact arrival counts in the QR dialog. `@hogsend/js` auto-captures `hs_ref` on init (config `captureRef: false` to disable; manual `hogsend.captureRef()` for SPAs).

  Migrations `0037`/`0038`/`0039`/`0040` are additive (nullable columns + indexes + a default-false boolean) — no data changes, no breaking API changes. New engine dependency: `qrcode` (mirrored in the create-hogsend template).

### Patch Changes

- 8a793ea: Campaign reaper: the in-flight (`queued`/`sending`) give-up now actually fires for poison campaigns.

  The give-up window was measured from `updatedAt`, but the stale sweep's own re-enqueue bumps `updatedAt` as its re-pick guard — so a deterministically-crashing campaign was re-bumped every cycle and could never age past the window (the give-up was dead code for in-flight rows). New nullable `campaigns.stale_since` column (migration 0042) separates "when did progress last happen" from "when did we last poke it": the stale sweep coalesce-sets it once on the first re-enqueue, every genuine progress flush of the send task clears it back to NULL, and the crash-path flush preserves it. The give-up clause reads `stale_since < now() - CAMPAIGN_GIVE_UP_AFTER_MS` — "continuously stuck for 6h with zero progress", which is what the docstring always claimed. `scheduled`/`waiting` give-ups are unchanged (still measured from `scheduledAt`/`nextStepAt`).

- 683b74a: `bucket_memberships.userEmail` is now normalized (trim + lowercase) at every write site — the realtime join, the reconcile cron, and the backfill task — and migration 0043 backfills existing rows (`UPDATE … WHERE user_email IS DISTINCT FROM lower(trim(user_email))`, a no-op for already-clean rows).

  Previously the realtime join wrote the email verbatim from the raw event payload, so a mixed-case membership email could case-miss its normalized `email_preferences` row — the reason every read site (campaign resolvers, suppression pre-filters) carried defensive `lower(trim(…))` joins (audience-model.md wart #1). Those read-side defenses are retained for one release as belt-and-braces and can then be stripped. The emitted `bucket:entered`/`bucket:left` events and the fast-expiry timer payload now carry the normalized address too.

- a9b5fc2: Studio journey detail: the Definition and Funnel cards move off the top of the page and into the flow's side panel, shown when no node is selected. The workflow is now the first thing on the page; selecting a node still swaps the panel to the node inspector. The funnel restacks vertically (label, drop badge, share of enrolled, count, ratio bar per stage) so it reads cleanly at panel width, and the node-type legend is gone — the "Left the journey" strip closes the funnel instead. Engine-line packages are version-bumped in lockstep with no code changes.
- Updated dependencies [8a793ea]
- Updated dependencies [a9d2b9d]
- Updated dependencies [a8b31e2]
- Updated dependencies [ed0351c]
- Updated dependencies [398ebf0]
- Updated dependencies [683b74a]
- Updated dependencies [398ebf0]
- Updated dependencies [3bc1b2a]
- Updated dependencies [a9b5fc2]
- Updated dependencies [d549293]
  - @hogsend/core@0.41.0
  - @hogsend/email@0.41.0
  - @hogsend/db@0.41.0
  - @hogsend/plugin-posthog@0.41.0
  - @hogsend/plugin-resend@0.41.0

## 0.40.0

### Minor Changes

- 4ebdcb9: Campaigns grow up into schedulable, code-first broadcasts.
  - **`sendAt` scheduling** — `POST /v1/campaigns` accepts a future ISO instant; the campaign is created `scheduled` and delivered by a punctual Hatchet scheduled run, with the reaper cron promoting any due-but-unfired row as backstop. A `sendAt` more than 60s in the past is rejected.
  - **`defineCampaign()`** — a broadcast as a committed file. The worker's boot reconciler upserts each definition (keyed `campaign-def:<id>`): future `sendAt` schedules, edits to a still-`scheduled` campaign sync on redeploy (moving `sendAt` re-schedules), a stale `sendAt` at first deploy is marked `expired` (never a surprise blast, grace window `CAMPAIGN_DEFINE_GRACE_MS` default 1h), and a `sent` campaign is retired — redeploys no-op. Wire via `createHogsendClient({ campaigns })`.
  - **Cancel** — `POST /v1/campaigns/{id}/cancel` cancels a `scheduled`/`queued`/`sending` campaign. A mid-send cancel stops at the next chunk boundary; completion uses a CAS so a cancel racing the final chunk is never overwritten. New statuses: `scheduled`, `canceled`, `expired` (db migration 0036 adds `scheduled_at`/`canceled_at`).
  - **List** — `GET /v1/campaigns?status=&limit=&offset=` (newest first, `hasMore`).
  - **Studio** — new Campaigns view (admin routes `GET/POST /v1/admin/campaigns...`): statuses, counts, scheduled-for, cancel.
  - **SDK** — `hs.campaigns.send({ sendAt, idempotencyKey })` (the key was previously accepted by the route but dropped by the SDK), `hs.campaigns.list()`, `hs.campaigns.cancel(id)`.
  - **CLI** — `hogsend campaigns send --at <iso> --idempotency-key <k>`, `campaigns list --status`, `campaigns cancel <id>`.
  - **Fixes** — the route/reaper enqueued sends with `.run()` (which waits for the whole blast to finish inside the request / cron timeout); now `runNoWait()`. The keyed create's `ON CONFLICT` now carries the partial-index predicate (`WHERE idempotency_key IS NOT NULL`) — without it Postgres rejected the insert (42P10).

### Patch Changes

- ee4518f: Give the engine's Better Auth its own cookie namespace so the Studio stops fighting a sibling web app's SSO cookie.

  The engine's Better Auth (the Studio, e.g. `t.hogsend.com`) used Better Auth's default cookie name (`__Secure-better-auth.session_token`) with no prefix. A sibling web app on the shared parent domain can set a cross-subdomain SSO cookie of that SAME default name (e.g. `crossSubDomainCookies: { domain: ".hogsend.com" }`), which the browser also delivers to the Studio host. The engine reads it under the shared name, looks the token up in its OWN database — a different DB — finds nothing, and `get-session` returns null, so the Studio bounces back to login in a loop even though the user "has a session" on the sibling app.

  The engine now sets `advanced.cookiePrefix`, so its session cookie is `__Secure-hogsend.session_token` (dev/http: `hogsend.session_token`) and no longer collides. The prefix is configurable via a new optional env `AUTH_COOKIE_PREFIX` (default `"hogsend"`), plumbed `env.ts → container.ts → createAuth`. This is server-config-only — no client, middleware, or literal cookie-name changes: every consumer resolves the session through `auth.api.getSession(...)`, which derives the prefixed name from the same options.

  Any sibling web app that intentionally shares a cross-subdomain cookie keeps Better Auth's default prefix, so its own single-sign-on is fully preserved; the two cookies simply no longer share a name.

  Note: renaming the cookie logs existing Studio sessions out ONCE (they must sign in again to mint a cookie under the new name). There is no database migration — session rows are untouched, and the old cookie lingers ignored until it expires. CLI-created and `STUDIO_ADMIN_*` bootstrap admins are unaffected. `AUTH_COOKIE_PREFIX` does not need to be set on any deploy; the `"hogsend"` default is authoritative.

- Updated dependencies [4ebdcb9]
- Updated dependencies [ee4518f]
  - @hogsend/core@0.40.0
  - @hogsend/email@0.40.0
  - @hogsend/db@0.40.0
  - @hogsend/plugin-posthog@0.40.0
  - @hogsend/plugin-resend@0.40.0

## 0.39.0

### Minor Changes

- aa3eedc: Boot-validate config ids — fail loud on unresolved references instead of silently mis-behaving.
  - `ANALYTICS_PROVIDER`: throw at boot when the env-selected id resolves to no registered provider (symmetric with `EMAIL_PROVIDER`); the raw `process.env` read distinguishes an explicit request from the zod default, so a no-analytics deploy still boots.
  - `ENABLED_JOURNEYS`: throw at boot on an id that matches no journey, with a did-you-mean. Bucket-reaction journey ids are accepted; validation is skipped when no top-level journeys are injected.
  - `JourneyRegistry.register()`: throw on a duplicate journey id instead of silently overwriting (which also double-routed the trigger).
  - Template `category`: boot-validate every template's category against the email-list namespace. Unknown → throw; an opt-IN list (`defaultOptIn:false`) excluded via `ENABLED_LISTS` → throw (excluding it un-gates consent at send time — CAN-SPAM/GDPR); an opt-OUT list excluded → warn; reserved built-ins and registered lists → ok.
  - `POST /v1/emails`: reject an unknown `category` (the request-time twin of the template-category guard — a caller-supplied category overrides the template's).

- df77fca: Studio visual journey flow — see a journey's control flow as a graph.
  - `@hogsend/core`: journey-graph IR — a typed node/edge schema for a journey's control flow.
  - `@hogsend/engine`: AST-based journey-graph extractor, per-stage `journey_logs` transitions for journey metrics, and an "open in editor" source-location affordance.
  - `@hogsend/studio`: journey flow view — dagre layout with decision nodes, forks, and inline email preview; a funnel view; quick actions (AI share, open-in-IDE); and Mermaid / image export.

- b3bb1f6: Fail the build on unregistered journey email template keys.

  `sendEmail`'s `template` is now typed against the registered-key union
  (`TemplateName`) instead of `string`, so a journey referencing an email template
  that was never registered is a compile error at every send site. As a runtime
  backstop, `@hogsend/email`'s `getTemplate` / `getTemplateDefinition` /
  `getPreviewText` throw a loud, actionable error naming the bad key and the
  registered ones (an own-property check, so inherited `Object.prototype` keys
  can't slip through). Fixes the class of bug where a journey could point at a
  template that doesn't exist and only fail when a real send ran.

### Patch Changes

- Updated dependencies [aa3eedc]
- Updated dependencies [df77fca]
- Updated dependencies [b3bb1f6]
  - @hogsend/core@0.39.0
  - @hogsend/email@0.39.0
  - @hogsend/db@0.39.0
  - @hogsend/plugin-posthog@0.39.0
  - @hogsend/plugin-resend@0.39.0

## 0.38.2

### Patch Changes

- e059b87: Harden long-running journeys against two narrow strand windows (both distinct from the recovery-first fix in the previous release).
  - **Durable-wait resumes survive a redeploy's slot saturation.** The journey task now sets `scheduleTimeout: "15m"` (the SDK default is ~5m). When a durable-wait resume is re-queued during a deploy and every worker slot is momentarily busy, the tighter default could cancel the resume in the queue and strand the enrollment in `waiting`; 15m gives it head-room to land on a freed slot. This adds no replay path — it is pure queue head-room.
  - **A transient DB error while resolving the enrollee's timezone no longer strands the row.** The pre-`run()` timezone lookup fetches the contact row and PostHog person props concurrently; the PostHog leg already swallowed errors but the contact read did not, so a blip there rejected out of the task _before_ the try/catch and left the just-inserted `active` row unhandled. The contact read now falls through to the client-default timezone, mirroring the PostHog leg.

  Journey `retries` are intentionally left at `0`: a retry replays `run()` from the top, and the tracked mailer / connector delivery is "missed > doubled" (it re-drives a `queued` row and voids the idempotency key of a failed send), so enabling retries would re-deliver any message whose `provider.send()` had already gone out before its durable status flip committed. Making sends provider-idempotent is a prerequisite and is tracked separately.

- Updated dependencies [e059b87]
  - @hogsend/core@0.38.2
  - @hogsend/db@0.38.2
  - @hogsend/email@0.38.2
  - @hogsend/plugin-posthog@0.38.2
  - @hogsend/plugin-resend@0.38.2

## 0.38.1

### Patch Changes

- 1bd79ff: Fix: multi-step `once` journeys silently stalling after their first durable wait.

  On an eviction-capable Hatchet engine (hatchet-lite >= v0.80.0) every `ctx.sleep` / `ctx.waitForEvent` evicts the durable task and **replays the journey `fn` from the top** on resume. The enrollment guards (`entryLimit`, email-preference, `trigger.where`, `enabled` / admin-disable, active-state) ran at the top of `fn` **before** the replay-recovery lookup by `hatchetRunId`. So on every resume they re-ran against live state — and for `entryLimit: "once"` the entry-limit guard found the row the first entry had created and returned `skipped: already_entered_once`, short-circuiting **before** recovery and `run()`. The journey never advanced past its first wait: it was stranded in `waiting`, and every email / step after the first sleep was silently dropped (no error, no `journey:failed` — nothing sweeps a stuck `waiting` row). Multi-step `once` journeys (welcome series, conversion nudges) therefore stopped completing whenever a worker redeploy or eviction landed in a wait window; short / `unlimited` journeys were unaffected.

  The recovery lookup now runs **first**: a resume recovered by `hatchetRunId` reuses its enrollment and bypasses the entry-eligibility guards (a resume is not an entry), while those guards run only on the genuinely-new-enrollment path. The same guards that also affected `once_per_period` (wait shorter than the period) and unsubscribe-during-a-wait are fixed by the same reorder. Sends inside `run` still re-check subscription (`ctx.guard.isSubscribed()`), and the tracked mailer enforces suppression at send time, so bypassing the entry-time preference gate on a resume never emails an unsubscriber. Exactly-once is preserved: a recovered resume keeps the same `stateId` / run-anchored idempotency keys, so a replayed pre-wait send dedups via the existing unique-index backstop. Covered by a new regression test that evicts a `once` journey at its first sleep, replays from the top, and asserts it resumes and completes with no duplicate send.

- Updated dependencies [1bd79ff]
  - @hogsend/core@0.38.1
  - @hogsend/db@0.38.1
  - @hogsend/email@0.38.1
  - @hogsend/plugin-posthog@0.38.1
  - @hogsend/plugin-resend@0.38.1

## 0.38.0

### Minor Changes

- b7a4a2d: Bulk suppression-list import + migration importer CLI.

  **Engine — `POST /v1/admin/suppressions/import`** (+ `GET /v1/admin/suppressions/import/{jobId}`): async bulk import of unsubscribes / bounces / spam complaints via a new `import-suppressions` Hatchet task (CSV or JSON, batches of 500, `import_jobs` lifecycle, errors capped at 100). Rows are `email` (required), `reason` (`unsubscribed` | `bounced` | `complained`, default `unsubscribed`), `externalId` (optional), mapped onto the existing `email_preferences` semantics — no schema change: `unsubscribed` → `unsubscribed_all`, `bounced` → `suppressed` + `bounce_count = GREATEST(bounce_count, 1)` (idempotent re-runs) + bounce timestamps, `complained` → `suppressed` with the bounce count untouched. Writes go through the single `upsertEmailPreference` choke point, which gains an `emitOutbound` opt-out (default `true`; the import passes `false`) so a historical import does not fan out per-row `contact.unsubscribed` outbound events.

  **Behavior change — `POST /v1/admin/contacts/import` no longer awaits the task run.** The route previously `await`ed `importContactsTask.run(...)` to completion before returning its 202, defeating the async job + status-poll contract on large imports. Both import routes now enqueue with `runNoWait()` fire-and-forget: the 202 means "queued", and a failed enqueue marks the job row `failed` (with the error recorded) so status pollers get a terminal state. Both routes also cap `data` at 4MB — the Hatchet gRPC message ceiling a bigger payload could never clear anyway.

  **Send-time suppression gate aggregates per address.** `checkSuppression` now reads every `email_preferences` row for the recipient address (the PK is `(user_id, email)`, so a suppression imported before the contact existed lives on a different row than later interactive writes) — any suppressed / unsubscribed-all signal on any row blocks the send, and category maps merge with explicit false winning.

  **CLI — new `hogsend import` command** (`@hogsend/cli`): migrates contacts _and_ suppression state into a running instance over the admin API, chunking large inputs into one import job per 5,000 rows and polling each to completion. `hogsend import csv --file <path> [--suppressions]` for generic header CSVs; `hogsend import loops --csv <audience.csv> [--api-key] [--check-suppressions]` for the Loops dashboard export (typed custom properties via the Loops API; per-contact suppression lookups at 10 req/s, imported as reason `bounced` since Loops merges bounces + complaints); `hogsend import customerio --app-key <key> [--region us|eu] [--segment <id>] [--esp-suppressions]` drives the Customer.io App API async people export end-to-end and optionally imports the ESP bounce/spam-report lists. Source-platform requests are rate-limited (10 req/s) with retry-on-429 backoff. Job polling aborts with an error (naming the job id) after 10 minutes without progress instead of hanging forever; the Loops suppression check aborts on auth/terminal errors rather than silently importing zero suppressions; the Customer.io export download inflates gzipped files.

  Other engine-line packages ride along to keep the version line uniform.

### Patch Changes

- 27ca9ea: Consent-gated storage seam: `@hogsend/js` now exports its storage adapters
  (`createMemoryStorage`, `createLocalStorage`) and `HogsendProvider` accepts a
  `storage` prop forwarded to `createHogsend` — so a host app can keep the SDK
  from persisting `hs_anon_id` until the visitor grants cookie/storage consent
  (pass a memory or consent-gated adapter), matching the cookieless-until-consent
  pattern already used for PostHog. Other engine-line packages ride along to
  keep the version line uniform.
- Updated dependencies [27ca9ea]
- Updated dependencies [b7a4a2d]
  - @hogsend/core@0.38.0
  - @hogsend/db@0.38.0
  - @hogsend/email@0.38.0
  - @hogsend/plugin-posthog@0.38.0
  - @hogsend/plugin-resend@0.38.0

## 0.37.3

### Patch Changes

- a1faed0: Keep the engine version line uniform: bump every engine-line package (and the `create-hogsend` scaffolder) alongside the `@hogsend/react` feed-archive fix, so all `@hogsend/*` packages publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay aligned.
- Updated dependencies [a1faed0]
  - @hogsend/core@0.37.3
  - @hogsend/db@0.37.3
  - @hogsend/email@0.37.3
  - @hogsend/plugin-posthog@0.37.3
  - @hogsend/plugin-resend@0.37.3

## 0.37.2

### Patch Changes

- 19ba821: `@hogsend/react`: clean feed-notification truncation + a reveal animation. Long titles and bodies now clamp to a token-driven N-line ellipsis (`--hs-feed-item-title-lines` / `--hs-feed-item-body-lines`, default 2) instead of being ragged-clipped mid-line with shaved descenders; the inline survey block is left untouched. New feed items also fade + lift in as they mount (`--hs-feed-item-enter-ms`), gated behind `prefers-reduced-motion` and kept clear of the swipe-to-archive exit animation.
- Updated dependencies [19ba821]
  - @hogsend/db@0.37.2
  - @hogsend/core@0.37.2
  - @hogsend/email@0.37.2
  - @hogsend/plugin-posthog@0.37.2
  - @hogsend/plugin-resend@0.37.2

## 0.37.1

### Patch Changes

- a9b12de: `@hogsend/react`: responsive in-app feed + survey card. The feed now sets its own type baseline so notification items don't balloon to a large host font-size, bodies are sized and muted for readability, and the `scale`/`nps` survey scale flows as a single shrink-to-fit row instead of wrapping into a ragged grid in narrow feeds (including the 380px bell popover).
- Updated dependencies [a9b12de]
  - @hogsend/db@0.37.1
  - @hogsend/core@0.37.1
  - @hogsend/email@0.37.1
  - @hogsend/plugin-posthog@0.37.1
  - @hogsend/plugin-resend@0.37.1

## 0.37.0

### Minor Changes

- f21fb2b: In-app component kit — survey/rating primitive, preference center, swipe-to-archive, BYO toast, and a notification-badge fix.
  - **Survey / rating primitive** — a surface-neutral `<Survey>` email component and an in-app survey feed block (`SurveyBlockView`) plus `sendSurvey()`. Answers ride the existing event spine (no new write path) and are readable from journeys via `ctx.waitForEvent`. New read-only `GET /v1/admin/reporting/breakdown` aggregates any event by a property value (count, average, optional NPS).
  - **`<PreferenceCenter>`** — per-category × per-channel notification preferences over `usePreferences`, bundleable into `<FeedPopover>` as a tab. New read-only `GET /v1/lists` catalog.
  - **Swipe-to-archive** — brought into `@hogsend/react` as a first-class affordance (pointer/touch swipe + an accessible archive button, wired to the existing `markAsArchived`).
  - **Toast** — polished default skin and first-class custom rendering (`renderToast`).
  - **Notification bell badge** — fixed `box-sizing` so the unread count renders as a solid, pinned circle under any host CSS reset.

### Patch Changes

- Updated dependencies [f21fb2b]
  - @hogsend/db@0.37.0
  - @hogsend/core@0.37.0
  - @hogsend/email@0.37.0
  - @hogsend/plugin-posthog@0.37.0
  - @hogsend/plugin-resend@0.37.0

## 0.36.1

### Patch Changes

- 3853800: fix(engine): provenance-pin engine-internal re-ingests so a contact's own canonical key never mints a phantom identified twin

  A server-side re-ingest keyed by `userId = <a contact's canonical key>` (which for an anonymous — or email+anon — contact IS its `anonymous_id`) was resolved through the value path, which only matches `external_id`, so it minted a second "identified" contact `{ external_id: <anonId> }`. That phantom twin then tripped the in-app feed's `collidesWithIdentified` guard, 403-ing the visitor out of their OWN feed (`anonymousId is not addressable`). The most direct trigger was the feed's own mark-read / mark-all re-ingests.

  Fix: engine-internal re-emit sites now carry the subject's unforgeable contact row id (`contactId`) and the resolver pins to that exact row (`resolveByContactId`, `FOR UPDATE`, follows merge-aliases to the survivor) — never value-resolving, never minting. The public `/v1/events`/`/v1/feed` routes cannot supply `contactId` (schemas omit it, handlers build the resolve literally, and it's mutually exclusive with the publishable clamp), so the anti-impersonation boundary is unchanged and `collidesWithIdentified` stays strict. Threaded through `ingestEvent` + the feed mark/clear re-ingests; genuine external identities (no `contactId`) take the unchanged value path.

- Updated dependencies [3853800]
  - @hogsend/db@0.36.1
  - @hogsend/core@0.36.1
  - @hogsend/email@0.36.1
  - @hogsend/plugin-posthog@0.36.1
  - @hogsend/plugin-resend@0.36.1

## 0.36.0

### Minor Changes

- 02dab59: Client-side layer: `@hogsend/js` (zero-dependency browser core — identity, capture, preferences, in-app feed, banners, toasts, reactive store) and `@hogsend/react` (provider, hooks, and the `NotificationBell`/`FeedPopover`/`NotificationFeed`/`Banner`/`Toast` components with a `--hs-*` themed override surface), plus the engine pieces that power them:
  - Publishable-key (`pk_`) browser-ingest auth (`requirePublishableOrIngest`, per-key origin allowlist, `allowed_origins` migration, reflective CORS, `GET /v1/lists/preferences`).
  - The in-app feed backend: `feed_items` table, `sendFeedItem()` + `send-feed` workflow, recipient-scoped `/v1/feed/*` routes with SSE fan-out.
  - `sendBanner()` on the feed primitive, and the server-side `generateUserToken` mint helper for identified browser sessions.

  Every client interaction is a first-party `inapp.*`/`banner.*` event through the ingest spine, so it can trigger a journey and fan to PostHog. `@hogsend/js` and `@hogsend/react` ride the engine version line but are opt-in (not `create-hogsend` scaffold defaults).

### Patch Changes

- Updated dependencies [02dab59]
  - @hogsend/db@0.36.0
  - @hogsend/core@0.36.0
  - @hogsend/email@0.36.0
  - @hogsend/plugin-posthog@0.36.0
  - @hogsend/plugin-resend@0.36.0

## 0.35.1

### Patch Changes

- afbfa22: Fix scaffolded apps crashing at boot ("Dynamic require of X is not supported") on engine 0.35.0+

  engine 0.35.0 added `ai` + `@openrouter/ai-sdk-provider` (for the Studio agent), but the `create-hogsend` template's `package.json` never declared them — so a consumer's tsup (which externalizes everything outside `@hogsend/*`) had no node_modules copy to externalize and instead bundled the CJS `ai` tree (transitively `@vercel/oidc`) into the ESM `dist`, which crashes at module-eval. The template now declares `ai`, `@openrouter/ai-sdk-provider`, plus the two other engine runtime deps that were also missing (`svix`, `picocolors`), so tsup externalizes them and they resolve from node_modules at runtime. `verify-scaffold` now boots the built app (api + worker) to catch this class of bundling regression, which a build-only smoke missed.

- Updated dependencies [afbfa22]
  - @hogsend/core@0.35.1
  - @hogsend/db@0.35.1
  - @hogsend/email@0.35.1
  - @hogsend/plugin-posthog@0.35.1
  - @hogsend/plugin-resend@0.35.1

## 0.35.0

### Minor Changes

- d510956: Studio co-working AI agent (GLM-5.2 via OpenRouter)

  Adds an in-Studio co-working agent: a bottom-right chat panel that reads the live
  instance (contacts, events, journeys, buckets, sends) and can act through the
  existing data plane — every write gated behind a human-in-the-loop confirmation.
  - Engine: streaming `POST /v1/admin/agent/chat` (Vercel AI SDK + OpenRouter,
    default model `z-ai/glm-5.2`) under the admin auth/rate-limit/audit stack; the
    OpenRouter key never leaves the server. Read tools auto-run; write tools mint a
    single-use, encrypted, Redis-burned proposal token that only
    `POST /v1/admin/agent/confirm` can execute (idempotent, audited,
    test-mode-aware tier reclassification).
  - Studio: launcher → slide-over drawer, multi-chat (localStorage), markdown
    rendering, tool-call cards, a tier-driven confirmation card, and per-message
    edit / rollback / regenerate over a virtualized thread.

  Opt-in and fail-closed: with no `OPENROUTER_API_KEY` the panel shows a calm
  "not configured" state and the routes 503. The rest of the engine-line packages
  move with the engine version line (no functional change in those).

### Patch Changes

- Updated dependencies [d510956]
  - @hogsend/core@0.35.0
  - @hogsend/db@0.35.0
  - @hogsend/email@0.35.0
  - @hogsend/plugin-posthog@0.35.0
  - @hogsend/plugin-resend@0.35.0

## 0.34.0

### Minor Changes

- 7abff9e: feat(engine): fan ingested events out to PostHog + fix Discord identity direction

  Mirror every ingested event into the active analytics provider from the ingest
  spine, keyed to the resolved canonical contact key. Opt-in via
  `analytics.eventMirror` (or the `ANALYTICS_EVENT_MIRROR` env override), default
  off. Excludes `source: "posthog"` events (echo-loop guard) and supports
  `allow`/`deny` event-name filters. Fires once on the fresh-insert side of the
  ingest idempotency guard, so retries never double-capture and journeys never
  call it.

  Discord inbound transforms no longer mint `userId: "discord:<id>"` — a pre-link
  member is anonymous (keyed by the `discord_id` column), so a later `/link`
  merges it into the email/web contact in the correct direction (`$create_alias`
  folds the Discord person onto the canonical one). Each inbound event now carries
  the actor's own snowflake in its properties (`authorId` / `reactorId` /
  `memberId`), so role grants and DMs fire for members who have not linked yet.

  Widen the connector-action contact resolver to also match `anonymous_id` and the
  uuid `id` column (uuid-shape-gated to avoid an invalid-uuid cast), so
  `member: user.id` resolves any canonical-key form for outbound actions.

### Patch Changes

- Updated dependencies [7abff9e]
  - @hogsend/db@0.34.0
  - @hogsend/core@0.34.0
  - @hogsend/email@0.34.0
  - @hogsend/plugin-posthog@0.34.0
  - @hogsend/plugin-resend@0.34.0

## 0.33.0

### Minor Changes

- 855b3e4: feat(plugin-discord): `removeRole` outbound action for tenure ladders.

  Adds a `removeRole` action mirroring `grantRole` (bot-REST `DELETE
.../roles/{roleId}`, idempotent, soft-fails on an unresolved member or a
  permission/hierarchy 403) so journeys can demote as well as promote — e.g. a
  Stranger → Piglet → Hog member lifecycle (drop Stranger on `/link`, drop Piglet
  on graduating to Hog after a 7-day tenure + a message). The rest of the engine
  line rides the version bump.

### Patch Changes

- Updated dependencies [855b3e4]
  - @hogsend/db@0.33.0
  - @hogsend/core@0.33.0
  - @hogsend/email@0.33.0
  - @hogsend/plugin-posthog@0.33.0
  - @hogsend/plugin-resend@0.33.0

## 0.32.1

### Patch Changes

- 51afd44: fix(engine): preserve Hatchet `this` binding in the journey side-effect memoize.

  `createMemoize` extracted Hatchet's `memo` into a variable and called it unbound
  (`const memo = ctx.memo; memo(fn, deps)`). The SDK's `memo` body opens with
  `this.throwIfCancelled()` and reads other `this`-bound fields, so the unbound
  call threw `Cannot read properties of undefined (reading 'throwIfCancelled')` —
  crashing EVERY journey side effect (`sendEmail` / `sendConnectorAction` /
  `ctx.trigger`) the moment an eviction-capable engine (hatchet-lite ≥ v0.80.0)
  made `supportsEviction === true`. Tests stub `memo` as a plain arrow fn and CI's
  hatchet-lite reports `supportsEviction: false`, so the buggy path was never
  exercised. Fixed by invoking `ctx.memo(fn, deps)` directly; added a regression
  test whose stub `memo` is a method that touches `this`.

- Updated dependencies [51afd44]
  - @hogsend/db@0.32.1
  - @hogsend/core@0.32.1
  - @hogsend/email@0.32.1
  - @hogsend/plugin-posthog@0.32.1
  - @hogsend/plugin-resend@0.32.1

## 0.32.0

### Minor Changes

- 8c672dc: Managed-link campaigns + connector engagement events.

  `link.clicked` is now a first-party bus event: a click on any NON-email managed
  link (Discord, SMS, referral, standalone Studio link) re-ingests through the
  journey pipeline, so a journey can `trigger` on — or `ctx.waitForEvent` for — a
  click of a SPECIFIC managed link (filter by `linkId`/`campaign`). The re-ingest
  is gated on `!isBot` (unfurl/prefetch bots that auto-fetch DM'd links are
  suppressed) and a personal link's `distinctId` (broadcast/public links carry no
  person). The per-hit outbound `link.clicked` webhook and the entire email
  branch are unchanged.

  `ctx.waitForEvent` gains an optional `where` predicate (the same model as
  `trigger.where`) so a journey can await a specific link's click mid-run. It runs
  an engine-side durable re-arm loop with a persisted `wait_deadline` (survives
  Hatchet replay), gap-proof re-scans, and scalar-narrowed properties; omitting
  `where` keeps the exact legacy single-wait. `ctx.history.events` gains an
  `event` name filter.

  Connector engagement events: the connector transform contract widens to
  `IngestEvent | IngestEvent[] | null`, and Discord reactions now fan out into a
  reactor-keyed `discord.reaction_added` (carrying the target author for
  distinct-people counting) plus, when the message author is known (resolved
  cache-only in the gateway worker — no REST), an author-keyed
  `discord.reaction_received` powering "your post resonated with N people". Adds
  `discord.reaction_removed` and a `grantRole` outbound action for the
  community-gamification loop (count an engagement event → grant a role + DM).

### Patch Changes

- 092cc7c: create-hogsend: finish the onboarding hand-off — Studio, Discord, and docs, not just Hatchet.

  Once a scaffold (and `bootstrap`) finishes, the "what now" now leads with the three
  touchpoints that matter — the Studio dashboard (`http://localhost:3002/studio`), the
  Discord invite (`discord.gg/rv6eZNvYrr`), and the docs — instead of dropping the user
  at the Hatchet dashboard. The bootstrap summary also states plainly that local infra
  is up but the app itself is NOT running yet: the compose stack is only Postgres + Redis
  - Hatchet, while the API and worker are your code, started with `dev` + `worker:dev`.
    A closing "Welcome to Hogsend" bookends the scaffolder's opening note.

  Two fixes ride along:
  - The CLI's git-init and dependency-install now run as async `spawn` instead of the
    blocking `spawnSync`. A clack spinner animates on a `setInterval`, and `spawnSync`
    froze the event loop for the whole (often 30s+) install — so the spinner sat dead on
    one frame and read as "is this stuck?". `spawn` keeps the loop free so it actually
    spins.
  - The engine dev banner pointed Studio at a Vite `:5173` origin that only exists in
    the monorepo, so a scaffolded `pnpm dev` showed a link that 404'd. It now points at
    the API's own `${url}/studio`, where the Studio SPA is actually served, and adds the
    Discord link.

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine
  version line.

- e7583f3: Journeys: exactly-once side effects across a Hatchet durable replay.

  Journey `run()` bodies call `sendEmail()`, `ctx.trigger()`, and `sendConnectorAction()` inline between durable waits. Hatchet replays a durable task from the top on worker crash, OOM, or redeploy, so these previously re-fired and could deliver duplicate emails / events / connector messages.

  Side effects are now exactly-once with **no journey-authoring change in the common case**. An `AsyncLocalStorage` journey boundary auto-derives a deterministic, branch-stable idempotency key (`workflowRunId : nearest-wait-label : discriminant`) and threads it through the existing `email_sends` / `user_events` unique-index short-circuits, plus a new `connector_deliveries` table (migration `0031`) for Telegram/Discord sends. A Hatchet `memo()` fast path skips the effect entirely before the DB on eviction-capable engines (>= v0.80.0). The one authoring rule (enforced by a loud throw on an intra-run key collision): pass a distinct `idempotencyLabel` when sending the same template, triggering the same event, or running the same connector action more than once in one journey on divergent branches. Adds `ctx.now()` (replay-stable clock) and `ctx.once()` (record-once per enrollment).

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine version line.

- ea4d9d0: Studio: Debug is now a global drawer with a typed (scalar) property builder.

  Firing a test event no longer means navigating to a `/debug` page. A **Fire event**
  button in the header (and the Overview getting-started CTA) opens a slide-out drawer
  from anywhere in Studio, so you can trigger a journey without leaving the page you're
  on. The `/debug` route, its sidebar item, and the old page are removed.

  The drawer also replaces the raw-JSON properties textarea with a **typed scalar
  editor**: each property is a key + a type (string / number / boolean) + a value, so
  the test event exercises `POST /v1/admin/events` with the same scalar types real code
  sends. Numbers that don't parse to a finite value fail loudly (no silent `NaN`/`null`),
  and a duplicate key is rejected rather than silently overwritten.

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine
  version line.

- ce700ae: Studio: an Events feed with source provenance + person drill-in, and event provenance on every ingested event.

  Studio gains an **Events** view — a filterable, paginated feed of every event ingested
  into the pipeline (`Event · Source · Person · Properties · Time`), with a **Live**
  auto-refresh toggle. Clicking an event opens its properties as **typed key/value rows**
  (string/number/boolean/null type chips); clicking the **person** opens the full contact
  drawer (properties + email activity + a timeline of their other events). The contact
  drawer also now renders the contact's **properties** (previously fetched but hidden).

  To make "where did this event come from?" answerable, events now carry a **source**.
  A new nullable `user_events.source` column (migration `0030`) is stamped at every
  ingestion entry point: webhook sources record their id (so PostHog → `posthog`, Stripe
  → `stripe`, …), the public data-plane API → `api`, the Studio Debug panel + admin
  enroll → `studio`, connectors → `connector`, journey triggers → `journey`, plus
  `bucket` / `tracking` / `import`. The Events feed shows + filters by it.

  The admin events list endpoint LEFT JOINs the live contact (matching the resolved key
  across `externalId` / `anonymousId` / `id`) so each event carries its person's email +
  contact id, and accepts a `source` filter. Pre-existing events have `source = null`.

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine
  version line.

- 32d9875: Studio: per-journey detail pages.

  Journeys in Studio were a single list with an inline funnel — there was no way to
  drill into one. Clicking a journey now opens a dedicated `/journeys/:id` page:
  - **Definition** — trigger event + `where` conditions, `exitOn` rules, `entryLimit`,
    and the `suppress` window.
  - **Funnel** — the existing enrolled → sent → opened → clicked → completed funnel.
  - **Email** — the templates the journey has actually sent, with sent/opened/clicked
    counts and an inline rendered preview (reusing the template-preview iframe). Scoped
    to email; other channels (Discord/Telegram) aren't shown.
  - **Instances** — a filterable, paginated browser of `journey_states`; each row opens
    a slide-out drawer with the instance's transition log and enrollment context.

  Backed by a new `GET /v1/admin/journeys/:id/templates` endpoint (distinct templates
  sent within the journey, derived from `email_sends` joined through `journey_states`).
  `StatusBadge` also gained journey-instance statuses (active/waiting/completed/exited)
  so they're visually distinguishable.

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine
  version line.

- 28e14de: Studio: a non-blocking setup checklist, and stop the domain page erroring without a Resend key.

  Opening Studio with no (or a send-only) email provider key made `GET /v1/admin/domain`
  return a 502 — "domains request to provider resend failed: … API key is invalid" — which
  the Setup view rendered as a scary error. A permission-denied (401/403) from the provider's
  domains API is a CONFIGURATION state, not a server error, so it now degrades gracefully:
  the domain status service catches it, engages the same warn-once + back-off the per-send
  path already uses, and returns a `200` with `status: null`. Transient failures (network/5xx)
  still surface as `502`.

  On top of that, a new `GET /v1/admin/readiness` endpoint reports per-area setup state
  (Studio admin, Hatchet, email provider key, data-plane API key, sending domain, PostHog) as
  `ok` / `action` / `optional`, and the Studio Setup page renders it as a non-blocking
  checklist above the sending-domain section. Nothing gates the UI: while it loads it shows a
  skeleton, and any probe failure degrades a single row rather than the page.

  The rest of the `@hogsend/*` line moves with this patch to stay on a single engine version
  line.

- Updated dependencies [092cc7c]
- Updated dependencies [e7583f3]
- Updated dependencies [8c672dc]
- Updated dependencies [ea4d9d0]
- Updated dependencies [ce700ae]
- Updated dependencies [32d9875]
- Updated dependencies [28e14de]
  - @hogsend/db@0.32.0
  - @hogsend/core@0.32.0
  - @hogsend/email@0.32.0
  - @hogsend/plugin-posthog@0.32.0
  - @hogsend/plugin-resend@0.32.0

## 0.31.1

### Patch Changes

- 79bb505: create-hogsend: repair the pnpm/yarn admin-create crash + onboarding UX pass.

  The scaffold's Studio-admin step (and the `studio:admin` package.json script) ran
  `node node_modules/.bin/hogsend …`, but under pnpm/yarn that bin is a POSIX shell
  shim — pointing `node` at it parsed shell as JavaScript and crashed with
  `SyntaxError: missing ) after argument list`. Both call sites now target the CLI's
  real ESM entry `node_modules/@hogsend/cli/dist/bin.js`, which resolves identically
  on npm/pnpm/yarn/bun. Plus a UX pass on the creator: a welcome banner, a
  dependency-free spinner on the silent Hatchet-token wait, and `hogsend connect
posthog` surfaced as a guided post-deploy step (shown even when PostHog is chosen
  without a pasted key).

  The rest of the `@hogsend/*` line moves with this patch to stay on a single
  engine version line (no code changes outside create-hogsend).

- Updated dependencies [79bb505]
  - @hogsend/db@0.31.1
  - @hogsend/core@0.31.1
  - @hogsend/email@0.31.1
  - @hogsend/plugin-posthog@0.31.1
  - @hogsend/plugin-resend@0.31.1

## 0.31.0

### Minor Changes

- 8422893: Restyle the cold-connect confirmation page + realign the scaffolder to the engine line.
  - **`@hogsend/engine`** — the engine-served cold-connect connect page (`GET /connect/<connector>`) is restyled to the Hogsend Studio "Crimzon" design language (ink surface, hairline-bordered card, Inter, eyebrow label, faint grain). New optional `ColdConnectBranding` fields — `iconSvg` (inline platform-logo SVG, shape-checked and fail-closed to the emoji badge), `eyebrow`, and `reassurance` (an "if this wasn't you, ignore this" footnote). Hardening: branding JSON embedded in the page's inline `<script>` is escaped against a `</script>` breakout, the page clears WCAG AA contrast, and it no longer pulls a third-party webfont.
  - **`@hogsend/plugin-telegram`** — the Telegram cold-connect branding now ships the real Telegram paper-plane logo + the reassurance copy, and its accent is darkened to `#1f6feb` so the white Confirm-button label clears WCAG AA.
  - **`create-hogsend`** — realigned to the engine version line. It had silently drifted to `0.22.0` on npm (8 minors behind) because it sits outside the `@hogsend/*` scope the release gate enforces uniformity on, so `create-hogsend@latest` scaffolded a stale app. `release-doctor` now asserts the scaffolder tracks the engine version so this can't recur.

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform.

### Patch Changes

- Updated dependencies [8422893]
  - @hogsend/plugin-posthog@0.31.0
  - @hogsend/plugin-resend@0.31.0
  - @hogsend/core@0.31.0
  - @hogsend/db@0.31.0
  - @hogsend/email@0.31.0

## 0.30.0

### Minor Changes

- e5f720e: feat(plugin-discord): adopt the cold-connect link-confirm flow (drop the typed-code /verify)

  Refactors `@hogsend/plugin-discord` onto the engine `createColdConnect()` primitive so Discord linking matches Telegram: `/link <email>` → emailed one-click confirm LINK → click → the engine-served connect page binds `discord_id` + email onto one contact + client-identifies. **`/verify` and the typed-code path are removed.**
  - **`@hogsend/plugin-discord`** — `InteractionDeps` is reworked (breaking): the code-flow callbacks (`mintCode`, `sendLinkCode`, `redeemCode`, `recordVerifyAttempt`) are dropped in favour of a single consumer-supplied **`requestConfirm({ discordUserId, email }) → { ok } | { ok: false, reason }`** that mints a server-sealed cold-connect token and emails the confirm link (the token never reaches the handler). The Enter-code component/modal, the `/verify` slash command, and the `CODE_MODAL`/`ENTER_CODE_BUTTON` custom-ids are deleted; `CustomIds` is now just `{ EMAIL_MODAL }`. The mint throttle moved entirely into `mintConfirm` (Redis-INCR, fail-closed). New export: `RequestConfirmResult`.
  - **`member_link` OAuth path is preserved** — its `resolveContact` (which runs `linkContact` + role-grant + the `discord.linked` emit for the operator/known-contact web-bind) is kept and is used ONLY by the OAuth branch, not the `/link` interactions path. Both bind paths stay at parity: `/link` grants the role via the cold-connect `afterBind` + emits via the exchange's `ingestEvent`; the OAuth branch keeps doing it via `resolveContact`.
  - **`apps/api`** is the in-monorepo reference consumer: it constructs `discordColdConnect = createColdConnect({ identityKind: "discordId", platformKey: id => id, buildIngest: scalar discordId, … })`, wires `requestConfirm` to `mintConfirm` + the transactional confirm email, and mounts the routes via the array form of `CreateAppOptions.routes`. The now-orphaned `transactional/discord-link-code` template is removed.

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform.

### Patch Changes

- Updated dependencies [e5f720e]
  - @hogsend/db@0.30.0
  - @hogsend/core@0.30.0
  - @hogsend/email@0.30.0
  - @hogsend/plugin-posthog@0.30.0
  - @hogsend/plugin-resend@0.30.0

## 0.29.0

### Minor Changes

- bbfd270: feat(engine): createColdConnect() — a reusable cold-connect primitive (generalizes the Telegram email-link flow)

  Extracts the Telegram cold-connect flow (`/link <email>` → emailed confirm link → click → server-sealed bind → client-side `posthog.identify`) into a channel-agnostic engine primitive so Discord, Telegram, and future connectors share one mechanism.
  - **`@hogsend/engine`**: new `createColdConnect({ connectorId, identityKind, platformKey, linkedEvent, identifyPropKey, buildIngest, branding, ttlSeconds?, throttle?, afterBind? })` → `{ mintConfirm, confirmUrl, routes }`. The factory owns the sealed-token store (Redis, `connectorId` sealed in the value), the connect page, and the `peek → ingestEvent → consume` exchange. Security invariants baked in: the bind runs only on a human POST (never a GET prefetch); the exchange body is `{tok}`-only (ids come solely from the sealed token — no graft); single-use peek-then-consume (a webhook/retry can't burn the link), and the token is consumed even if `afterBind` throws (at-least-once, idempotent-required); a fail-closed Redis-INCR mint throttle; cross-connector token isolation (basePath + idempotency key + a `binding.connectorId === connectorId` assert, 410 on mismatch). The exchange uses `ingestEvent` (folds the platform key + email onto one contact and routes the welcome journey) and returns the canonical `contactKey`, which the page hands to `posthog.identify` — keyed to the server-proven id, never a client-supplied one.
  - **`CreateAppOptions.routes`** now accepts a single fn **or an array** of route fns, so a consumer can mount `[existingRoutes, coldConnect.routes]` without clobbering.
  - **`@hogsend/plugin-telegram`**: refactored onto the primitive (`telegramColdConnect = createColdConnect(...)`); the bespoke `telegram-connect.ts` page/exchange and the confirm-token family in `link.ts` are removed (the `/start` deep-link path stays). The connect basePath is unchanged (`/connect/telegram`), so confirmation emails in flight keep resolving.
  - **`apps/docs`**: the marketing PostHog init now sets `cross_subdomain_cookie: true` so a **consented** visitor's distinct_id is written to a `.hogsend.com` cookie — letting a cold-connect connect page (served off the API host) read their existing id and fold prior browsing into the proven identity. Pre-consent behaviour (memory-only, no cookie) is unchanged.

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform.

### Patch Changes

- Updated dependencies [bbfd270]
  - @hogsend/db@0.29.0
  - @hogsend/core@0.29.0
  - @hogsend/email@0.29.0
  - @hogsend/plugin-posthog@0.29.0
  - @hogsend/plugin-resend@0.29.0

## 0.28.0

### Minor Changes

- ed06b92: feat(connectors): @hogsend/plugin-telegram + live-only journey_states unique index

  Adds `@hogsend/plugin-telegram` — an inbound webhook connector (messages, `/start`
  deep-link, `/link` email-confirm cold connect) with journey-callable
  `sendMessage`/`dm` actions and Redis-token linking (peek-then-consume so a Telegram
  webhook retry can't burn a link mid-flight).

  Engine: `uq_user_journey_active` is now a PARTIAL unique index scoped to live rows
  (`status IN ('active','waiting')`) so an `unlimited` journey can complete more than
  once per user — the old full `(user_id, journey_id, status)` index threw `23505` on
  the second completion. Ships migration `0029`. `contacts.properties.telegram` now
  deep-merges (mirrors `discord`).

  All engine-line packages are bumped uniformly to keep the version line and the
  scaffold's caret pins consistent.

### Patch Changes

- Updated dependencies [ed06b92]
  - @hogsend/core@0.28.0
  - @hogsend/db@0.28.0
  - @hogsend/email@0.28.0
  - @hogsend/plugin-posthog@0.28.0
  - @hogsend/plugin-resend@0.28.0

## 0.27.0

### Minor Changes

- f771ae0: feat(links): generic first-party link tracker — mint, manage, and stitch tracked links outside email

  Extracts the email link-tracking machinery into a channel-agnostic primitive so any
  channel (Studio, Discord, SMS, share links) can mint first-party tracked links.
  - **`@hogsend/engine`**: new `mintLink({ db, url, baseUrl, source, type, label?, campaign?, distinctId?, createdBy? })` — the managed counterpart to the email HTML-rewrite path. Inserts a durable `links` row (operator/campaign identity) plus a `tracked_links` click-counter row that back-references it via `link_id`, and returns the `/v1/t/c/:id` redirect URL. Email is unchanged: it keeps rewriting HTML at send time with `tracked_links.link_id` NULL, so the two stay independent consumers of the same click spine.
  - **Share-safe by construction**: a link is identity-bearing (carries a `distinctId` the click can stitch) ONLY when `type: "personal"`. A `public` link NEVER carries a person token — a reshared public link attributes by campaign only. Destinations are validated http(s) at mint time (closes the latent open-redirect).
  - **Single-use identity-token burn**: the `hs_t` redirect token is now single-use — the first `POST /v1/t/identify` exchange wins; a replayed/reshared token is a 200 no-op (Redis `SET NX` on a sha256 of the token, TTL = token lifetime). Best-effort: a Redis fault degrades to the pre-burn behaviour rather than coupling the exchange to Redis liveness.
  - **`@hogsend/studio`**: a new "Links" view to create and manage tracked links (mint personal/public links, copy the short URL, view per-link click counts, archive). Backed by admin CRUD at `/v1/admin/links` (list/get/create/update/archive), with the click count computed on read from `tracked_links.click_count`.
  - **`@hogsend/db`**: new `links` table + `tracked_links.link_id` FK (additive migration `0028`).

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform (the scaffold pins `^ENGINE_VERSION`).

### Patch Changes

- Updated dependencies [f771ae0]
  - @hogsend/db@0.27.0
  - @hogsend/core@0.27.0
  - @hogsend/email@0.27.0
  - @hogsend/plugin-posthog@0.27.0
  - @hogsend/plugin-resend@0.27.0

## 0.26.0

### Minor Changes

- 78c9ef6: feat(connectors): connect-DX polish + multi-bot-shaped readiness
  - **`@hogsend/engine`**: the connect-info `ingressSecretConfigured` field is renamed `legacyIngressSecretConfigured` (deprecated, kept one minor) — readiness is now driven off `workerOnline` (the owned heartbeat), since the inline runtime never uses the ingress secret. The connector runtime also logs a loud, actionable error when a configured runtime can't acquire its lease for ~30s (Redis unreachable or contended) instead of silently never connecting (which previously mis-read as "intents not enabled").
  - **`@hogsend/plugin-discord`**: the gateway runtime auto-registers the `/link` + `/verify` slash commands (globally + idempotently) when the socket comes up — no more separate `discord:register-commands` step, and it self-heals after a token rotation. Exports `registerSlashCommands` + `LINK_VERIFY_COMMANDS`.
  - **`@hogsend/cli`**: `hogsend connect discord --status` drops the stale ingress-secret line for `worker online`, adds a worker-offline hint, and returns a 404-specific error when the consumer `/secrets`+`/wire` routes aren't mounted.
  - **`@hogsend/studio`**: the integrations card drops the ingress-secret signal, adds a worker-offline hint panel, and renders the rich gateway card for ANY `transport === "gateway"` connector (not the literal `"discord"` id) — so a second Discord bot would render its own card for free (the seam stays many-bots-shaped).

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform (the scaffold pins `^ENGINE_VERSION`).

### Patch Changes

- Updated dependencies [78c9ef6]
  - @hogsend/core@0.26.0
  - @hogsend/db@0.26.0
  - @hogsend/email@0.26.0
  - @hogsend/plugin-posthog@0.26.0
  - @hogsend/plugin-resend@0.26.0

## 0.25.0

### Minor Changes

- 9a87335: feat(engine): the connector runtime — a worker-hosted, leader-leased inbound gateway socket plus a journey-callable outbound action API.
  - **`@hogsend/engine`**: gateway-transport connectors (Discord) now run their long-lived socket **inline inside the Hatchet worker** — no separate service, no `CONNECTOR_INGRESS_SECRET`. A Redis leader lease guarantees exactly one replica holds the socket per bot token, with bounded automatic failover; dispatches feed `transform`→`ingest` in-process, and only the lease-holder writes the (now connector-neutral) liveness heartbeat Studio reads, so "Worker Online / Bot Installed" reflects OWNED liveness a stray process cannot fake. Activation is automatic when a gateway connector + its bot token are present (`ENABLE_CONNECTOR_RUNTIMES`, `CONNECTOR_RUNTIME_HOST=worker` by default). Wire it with `createWorker({ connectorRuntimes: { discord: createDiscordRuntime } })`. The seam is connector-agnostic — a second connector (Slack, …) implements only `defineConnector` + a `ConnectorRuntime` factory and reuses lease election, the heartbeat, and the admin projection unchanged.
  - **`@hogsend/engine`**: outbound actions are a separate, socket-free face — `sendConnectorAction({ connectorId, action, args })` (a standalone import, not on `ctx`) invokes registered `defineConnectorAction`s, independent of the inbound socket (a deployment with the gateway off can still send).
  - **`@hogsend/plugin-discord`**: ships `createDiscordRuntime` (the gateway runtime factory) and `discordActions` (`sendChannelMessage`, `broadcastToChannel`, `mentionMembers`, `mentionRole`, `dmMember`); register the actions via `createHogsendClient({ connectorActions: discordActions })`. The standalone `discord-worker` entry remains as an advanced escape hatch (`CONNECTOR_RUNTIME_HOST=standalone`).

  Additive and opt-in. The remaining engine-line packages are version-only bumps to keep the engine release line uniform (the scaffold pins `^ENGINE_VERSION`).

### Patch Changes

- Updated dependencies [9a87335]
  - @hogsend/core@0.25.0
  - @hogsend/db@0.25.0
  - @hogsend/email@0.25.0
  - @hogsend/plugin-posthog@0.25.0
  - @hogsend/plugin-resend@0.25.0

## 0.24.0

### Minor Changes

- a637866: feat: AI agent integration — recent-events history read, AI SDK journeys, and Eve durable churn-save
  - **`@hogsend/core` / `@hogsend/engine`**: add `ctx.history.events({ userId, limit?, within? })` — a generic newest-first read of a user's recent events (with `RecentEventsOptions` / `RecentEvent` types), the foundation for assembling agent context bundles.
  - **`@hogsend/engine`**: the webhook-source route now resolves a source's auth secret from `process.env[auth.envKey]` when the engine's validated env doesn't declare that key, so a consumer-defined `signature`/`match` webhook source can bring its own secret. Behavior is unchanged for engine presets and stays fail-closed (an unset `signature` secret is still a 401) — this fixes BYO signature sources (e.g. an Eve HITL callback) that previously could not resolve their secret.
  - **`create-hogsend`**: a freshly scaffolded app now ships a working Tier-1 AI onboarding journey (`src/agents/` + `ctx.history.events()`-backed user context) and gains `ai` + `@ai-sdk/anthropic`; new docs cover the three AI SDK integration tiers (inline, tools, and Eve durable HITL).

  The remaining engine-line packages are version-only bumps to keep the engine release line uniform (the scaffold pins `^ENGINE_VERSION`).

### Patch Changes

- Updated dependencies [a637866]
  - @hogsend/core@0.24.0
  - @hogsend/db@0.24.0
  - @hogsend/email@0.24.0
  - @hogsend/plugin-posthog@0.24.0
  - @hogsend/plugin-resend@0.24.0

## 0.23.1

### Patch Changes

- 14296d8: fix(admin): suppressions "All" view listed every contact, and harden two sibling unbounded-query routes

  The admin Suppressions "All" filter built no WHERE clause (`typeFilter` returned
  `undefined`), so Drizzle returned every `email_preferences` row — making every
  contact look suppressed even though none were (deliverability was never affected;
  the send-gate only blocks on `suppressed`/`unsubscribedAll`). The "All" case now
  restricts to genuinely-suppressed recipients (`suppressed OR unsubscribedAll OR
bounceCount > 0`).
  - **preferences PUT**: un-suppressing (`suppressed: false`) now also clears
    `bounceCount`/`lastBounceAt`, so a bounced recipient actually leaves the list
    instead of being pinned there forever.
  - **studio contact drawer**: its un-suppress button now sends `unsubscribedAll:
false` too, so it works for unsubscribed contacts (previously a no-op for them).
  - **bulk events replay**: refuses an unscoped replay (`400`) instead of silently
    re-pushing the most-recent events through ingestion when no `eventIds`/filter
    is given.
  - **sends CSV export**: signals truncation via `X-Hogsend-Export-Truncated` when
    the 50k row cap is hit, so a partial export isn't mistaken for the full history.

- Updated dependencies [14296d8]
  - @hogsend/core@0.23.1
  - @hogsend/db@0.23.1
  - @hogsend/email@0.23.1
  - @hogsend/plugin-posthog@0.23.1
  - @hogsend/plugin-resend@0.23.1

## 0.23.0

### Minor Changes

- 45f68d3: PostHog identity stitching across web, email, server & Discord.

  Establishes one canonical, ever-identified `distinct_id` per person (the Hogsend
  contact key) and absorbs every other id into it while still anonymous, fixing
  the one-email-many-persons fragmentation.
  - `@hogsend/core`: provider-neutral `mergeIdentities` + `identityMerge`
    capability on the `AnalyticsProvider` contract (both optional; `distinctId` is
    the surviving/canonical id, `alias` the absorbed anonymous one).
  - `@hogsend/plugin-posthog`: `mergeIdentities` via native `client.alias` in the
    correct (PostHog docs) direction, fire-and-forget.
  - `@hogsend/engine`: `mergeAnalyticsIdentities` helper + two resolver emission
    points (collide-merge + key-flip) with identified-key filtering and
    idempotency so a retry never re-aliases; `/v1/events` `anonymousId` threading
    so the contact key can equal the browser anon id (zero-merge); identity-bearing
    tracked links (`link.clicked` event, scoped tokens, server-side alias at
    `/v1/t/identify`) with referral links token-less by default (anti-hijack).
  - `@hogsend/client`: optional `anonymousId` on event/contact inputs.
  - `@hogsend/plugin-discord`: `/link` contact-merge propagates a PostHog merge via
    the shared identity service.

  Additive and off by default; no forced migration. The other engine-line packages
  ride the same minor to keep the version line uniform.

### Patch Changes

- Updated dependencies [45f68d3]
  - @hogsend/core@0.23.0
  - @hogsend/db@0.23.0
  - @hogsend/email@0.23.0
  - @hogsend/plugin-posthog@0.23.0
  - @hogsend/plugin-resend@0.23.0

## 0.22.0

### Minor Changes

- 4a742dd: feat(discord): inbound Gateway connector + outbound destination + in-Discord email linking

  Adds `@hogsend/plugin-discord` — both faces of one integration under
  `meta.id = "discord"`, plus the engine connector subsystem it rides on.
  - **Inbound** — a `transport: "gateway"` connector. A separate long-lived
    Gateway worker (`@hogsend/plugin-discord/gateway`, its own process) dials
    Discord and POSTs raw dispatches to `POST /v1/connectors/discord/ingress`
    (header `x-hogsend-ingress-secret`, env `CONNECTOR_INGRESS_SECRET`, ≥32 chars,
    fail-closed). The server-side transform emits `discord.message_sent`,
    `discord.reaction_added`, `discord.member_joined`, and
    `discord.presence_active` into `ingestEvent` — stored in `user_events` and
    upserted onto a contact. Bot/webhook/system messages and offline/absent
    presence are dropped; each event carries a deterministic `idempotencyKey`.
  - **Identity** — `contacts.discord_id` is a new indexed merge key (a 4th
    identity Kind, with a partial unique index; migration ships in `@hogsend/db`).
    `contacts.properties.discord` carries `id` and derived first-party `last_seen`
    always, plus observed `username`/`global_name`/`avatar`/`joined_at`/`roles`
    (deep-merged one level, non-clobbering; `null` is never written).
  - **In-Discord linking** — `/link` opens an email modal; a valid address mails a
    6-digit single-use code via a transactional template (15-min TTL, bound to the
    invoking Discord user, hashed at rest, rate limited 5/user + 3/email per
    15 min). An "Enter code" button opens a code modal that redeems it and resolves
    the contact via an ephemeral Components-V2 card. `/verify <code>` is the typed
    fallback. Every interaction is ed25519-verified (native `node:crypto`) with a
    ±300s timestamp replay window. A new `connector_link_codes` table backs the
    codes.
  - **Outbound** — `discordDestination` posts one Discord-markdown line per
    lifecycle event to a channel on the durable outbound spine. Wire resolution
    prefers the no-bot-token incoming webhook (`config.webhookUrl`, accepts 204),
    falling back to bot-REST (`config.channelId` + `endpoint.secret`).
  - **Routes** — the engine adds `/v1/connectors/discord/{ingress,interactions,
oauth/callback}` (per-IP rate-limited at 60/min except `/ingress` and
    `/interactions`, which are gated by the ingress secret and ed25519+replay
    respectively). `@hogsend/cli` gains a `connect discord` flow; `@hogsend/studio`
    gains a Discord integration view.

  The package is consumer-mounted (the engine ships no Discord code; wire it with
  `createDiscordConnector` + `createHogsendClient`, and run the Gateway worker as a
  separate process). The one-click `hogsend connect discord` install / OAuth
  member-link is not wired in the dogfood consumer yet (the consumer-mounted
  `secrets`/`wire` admin routes are unmounted), so that CLI path 404s today — the
  env-only inbound path and the modal `/link` are the live identity paths.

  First npm publish of `@hogsend/plugin-discord` is MANUAL — CI cannot create a
  brand-new `@hogsend/*` package.

  `contacts.discord_id` (and `connector_link_codes`) are schema changes — run
  `db:migrate` before deploying.

### Patch Changes

- 4a742dd: fix(connect): purge derived credentials on disconnect, enforce minted secret immediately, validate region URL

  Fast-follows on the one-click PostHog connect:
  - Disconnect (`DELETE /v1/admin/provider-credentials/:providerId`) now purges
    the `derived` credential row (minted webhook secret + grabbed `phc_`) too,
    not just the oauth grant — no orphaned rows linger.
  - The inbound webhook source's secret cache is busted the moment connect mints
    a secret, so it is enforced immediately instead of after the ~30s recheck TTL.
  - Removed the now-unreachable `webhook_secret_missing` 409 branch (the loop
    always resolves or mints a secret before provisioning).
  - The CLI region prompt validates a custom host URL up front instead of
    surfacing a cryptic "Failed to parse URL" during discovery.

- Updated dependencies [4a742dd]
- Updated dependencies [4a742dd]
  - @hogsend/db@0.22.0
  - @hogsend/core@0.22.0
  - @hogsend/email@0.22.0
  - @hogsend/plugin-posthog@0.22.0
  - @hogsend/plugin-resend@0.22.0

## 0.21.1

### Patch Changes

- 6fe64f6: fix(connect): purge derived credentials on disconnect, enforce minted secret immediately, validate region URL

  Fast-follows on the one-click PostHog connect:
  - Disconnect (`DELETE /v1/admin/provider-credentials/:providerId`) now purges
    the `derived` credential row (minted webhook secret + grabbed `phc_`) too,
    not just the oauth grant — no orphaned rows linger.
  - The inbound webhook source's secret cache is busted the moment connect mints
    a secret, so it is enforced immediately instead of after the ~30s recheck TTL.
  - Removed the now-unreachable `webhook_secret_missing` 409 branch (the loop
    always resolves or mints a secret before provisioning).
  - The CLI region prompt validates a custom host URL up front instead of
    surfacing a cryptic "Failed to parse URL" during discovery.

- Updated dependencies [6fe64f6]
  - @hogsend/core@0.21.1
  - @hogsend/db@0.21.1
  - @hogsend/email@0.21.1
  - @hogsend/plugin-posthog@0.21.1
  - @hogsend/plugin-resend@0.21.1

## 0.21.0

### Minor Changes

- ccc89ed: feat(connect): one-click PostHog connect — derive key, mint secret, keyless start

  `hogsend connect posthog` becomes the single front door. It runs the OAuth
  handshake first (region via prompt or `--posthog-host`, no `phc_` paste needed),
  mints + persists the webhook secret server-side, creates the PostHog→Hogsend
  webhook destination, and grabs the project's public key on the way through. The
  inbound webhook source resolves the minted secret from the credential store at
  request time, so the loop verifies without a redeploy.

  The OAuth scope set is front-loaded (4 → 13) so future features land without
  forcing a reconnect; `connect-info` surfaces a `scopeGap` to nudge
  already-connected users to re-consent. The `create-hogsend` scaffold makes the
  `phc_` paste optional, pointing at `hogsend connect posthog` instead.

  Engine additions (additive): `getDerivedCredential`/`saveDerivedCredential` +
  `DerivedCredentialPayload`, the `"derived"` `CredentialKind`, and
  `EXPECTED_POSTHOG_SCOPES`.

  Note (deploy ordering): the hosted CIMD document must serve the 13-scope set
  before the new CLI requests it, or PostHog rejects the broader consent.

### Patch Changes

- Updated dependencies [ccc89ed]
  - @hogsend/core@0.21.0
  - @hogsend/db@0.21.0
  - @hogsend/email@0.21.0
  - @hogsend/plugin-posthog@0.21.0
  - @hogsend/plugin-resend@0.21.0

## 0.20.0

### Minor Changes

- e44d400: `hogsend connect posthog` — one command wires the whole PostHog loop. The
  CLI runs a public-client OAuth flow (PKCE S256, loopback callback, no
  client secret; the OAuth server is discovered from your instance's own
  PostHog host so the region is always right and self-hosted instances
  degrade to the personal-key path), stores the credential encrypted at rest
  (new `provider_credentials` table + admin routes; tokens never leave the
  server once stored), and provisions the PostHog → Hogsend webhook
  destination idempotently (adopts an existing destination instead of
  duplicating; refuses when `POSTHOG_WEBHOOK_SECRET` is unset rather than
  wiring an unauthenticated endpoint). Person reads prefer the OAuth token
  and fall back to `POSTHOG_PERSONAL_API_KEY`; a credential stored at
  runtime is picked up by the running api and worker within ~30 seconds, no
  restart. (The full engine line rides together per release discipline.)
- 9710ced: Contact → analytics-person propagation: the `posthog` destination preset
  gains `config.syncPersons` — `contact.created` / `contact.updated` events
  become `$set` captures of the contact's `properties` under its canonical
  key (the same distinct id the identify loop uses), and a scope-`all`
  `contact.unsubscribed` sets `hogsend_unsubscribed: true`. Privacy-first:
  only `properties` travel, never email or identifiers; without the flag,
  `contact.*` events are skipped (previously they fell through to the
  generic capture branch, which could never address them correctly). The
  engine-seeded destination (`ENABLE_POSTHOG_DESTINATION`) subscribes the
  contact events and enables the flag, reconciling pre-upgrade seeded rows
  without overriding an explicit operator `syncPersons: false`. (The full
  engine line rides together per release discipline.)

### Patch Changes

- Updated dependencies [e44d400]
- Updated dependencies [9710ced]
  - @hogsend/db@0.20.0
  - @hogsend/core@0.20.0
  - @hogsend/email@0.20.0
  - @hogsend/plugin-posthog@0.20.0
  - @hogsend/plugin-resend@0.20.0

## 0.19.0

### Minor Changes

- bbc37e7: Provider-neutral analytics: the `AnalyticsProvider` contract (the analytics
  sibling of `EmailProvider`, authored via `defineAnalyticsProvider`) lands in
  `@hogsend/core`, with person reads (`getPersonProperties`), person writes
  (`setPersonProperties` — `set`/`setOnce`/`unset`), and capture.
  `createHogsendClient`'s `analytics` option now mirrors `email`
  (`{ provider?, providers?, defaultProvider? }`, env preset + consumer-last,
  `ANALYTICS_PROVIDER` selection); legacy `PostHogService` inputs are
  adapter-wrapped and keep working. `client.analyticsProviders` is the registry,
  `client.analytics` the resolved active provider.

  PostHog person reads are FIXED — they were silently dead (the write-only
  `phc_` project key sent to the ingestion host at a legacy path). Reads now use
  `POSTHOG_PERSONAL_API_KEY` (a personal API key scoped `person:read`) against
  the private API host (derived from `POSTHOG_HOST`, override
  `POSTHOG_PRIVATE_HOST`) with one-shot project-id discovery (override
  `POSTHOG_PROJECT_ID`). Without the personal key, reads soft-fail to contact
  property fallbacks — now surfaced once at boot and by `hogsend doctor`
  instead of silently. Person WRITES need no extra credential (they ride the
  capture pipeline as `$set`/`$set_once`/`$unset`); `createPostHogProvider` is
  the reference implementation. The scaffold's `env.example` documents the
  two-credential model. (The full engine line rides together per release
  discipline.)

### Patch Changes

- Updated dependencies [bbc37e7]
  - @hogsend/db@0.19.0
  - @hogsend/core@0.19.0
  - @hogsend/email@0.19.0
  - @hogsend/plugin-posthog@0.19.0
  - @hogsend/plugin-resend@0.19.0

## 0.18.0

### Minor Changes

- 6434a65: Close the analytics identity loop: `POST /v1/events` now returns `contactKey` —
  the contact's canonical key (`external_id ?? anonymous_id ?? id`), the same key
  outbound destinations emit as `userId` and `hs_t` identity tokens resolve to —
  so a consumer site can `identify()` its analytics session against the contact
  without any PII round-trip.

  To make that key safe to circulate, identity resolution now round-trips it:
  `findByKey` falls back to the contact row id for external-kind lookups (an
  email-only contact's canonical key IS its row id), and a merge records the
  email-only loser's row-id key as an external alias — so a key that left the
  system (Hatchet payloads, destination `userId`s, `hs_t` stitches, forwarded
  PostHog webhooks) always resolves back to the same live contact instead of
  minting a duplicate. (The full engine line rides together per release
  discipline.)

### Patch Changes

- Updated dependencies [6434a65]
  - @hogsend/db@0.18.0
  - @hogsend/core@0.18.0
  - @hogsend/email@0.18.0
  - @hogsend/plugin-posthog@0.18.0
  - @hogsend/plugin-resend@0.18.0

## 0.17.1

### Patch Changes

- e459fb5: Fix the Studio password-reset link landing on the login card instead of the reset form. The engine's bare `/studio` → `/studio/` redirect dropped the query string, losing better-auth's `?token=…`; the redirect now preserves it, and the Studio's reset redirect targets `/studio/` directly so the link skips the hop entirely. (The full engine line rides together per release discipline.)
- Updated dependencies [e459fb5]
  - @hogsend/db@0.17.1
  - @hogsend/core@0.17.1
  - @hogsend/email@0.17.1
  - @hogsend/plugin-posthog@0.17.1
  - @hogsend/plugin-resend@0.17.1

## 0.17.0

### Minor Changes

- a3e15c4: Keep the engine version line uniform for the Studio crimzon design-system release — all engine-line packages move to the same minor together, and the scaffold republishes with the matching `ENGINE_VERSION` pins.

### Patch Changes

- Updated dependencies [a3e15c4]
  - @hogsend/db@0.17.0
  - @hogsend/core@0.17.0
  - @hogsend/email@0.17.0
  - @hogsend/plugin-posthog@0.17.0
  - @hogsend/plugin-resend@0.17.0

## 0.16.0

### Minor Changes

- 5fdd9fa: Semantic links follow-ups: the hosted answer page and cross-device identity.

  **Hosted answer page** — a semantic link with no landing page of its own can
  point at the engine: `href={HOSTED_ANSWER_HREF}` (new in `@hogsend/email`)
  resolves at send time to `GET /v1/t/a/:linkId`, a minimal engine-served page
  that confirms the recorded answer and offers a free-text box. Submissions
  ingest as `<event>.comment` (one per send + event, `semc:` idempotency key) —
  a real consumer event journeys can wait on and destinations receive. The
  scaffold's `feedback-checkin` example now lands there by default.

  **Cross-device identity (`hs_t`)** — opt-in via `TRACKING_IDENTITY_TOKEN=true`:
  tracked-link redirects append a one-hour identity token to the destination
  URL; the landing site exchanges it at the new `POST /v1/t/identify` for the
  distinct id and calls `posthog.identify`, merging the email click with the
  web session. Tokens are AES-256-GCM **encrypted** with `BETTER_AUTH_SECRET`
  (a distinct id can be an email address — nothing readable travels in a URL,
  history entry, or referrer). New exports: `generateIdentityToken`,
  `validateIdentityToken`, `InvalidIdentityTokenError`.

### Patch Changes

- Updated dependencies [5fdd9fa]
  - @hogsend/core@0.16.0
  - @hogsend/db@0.16.0
  - @hogsend/email@0.16.0
  - @hogsend/plugin-posthog@0.16.0
  - @hogsend/plugin-resend@0.16.0

## 0.15.0

### Minor Changes

- ee3b670: Journey `where` builder — code-first trigger/exit conditions.

  `trigger.where` and `exitOn[].where` now accept a builder function alongside
  the declarative array, mirroring bucket criteria:

  ```ts
  trigger: {
    event: "nps.detractor",
    where: (b) => b.prop("score").lte(3),
  },
  ```

  The function resolves ONCE at `defineJourney` time (via the existing
  `criteriaBuilder`) into the byte-identical `PropertyCondition[]` POJOs, so the
  stored `JourneyMeta`, registry zod parse, `checkExits`, admin routes, and
  Studio all keep seeing plain data. Return a single condition or an array
  (AND-ed). New types: `JourneyMetaInput`, `JourneyWhere`, `JourneyWhereBuilder`
  in `@hogsend/core`. Fully backward compatible — the array form is unchanged
  and remains the wire/HTTP format.

### Patch Changes

- Updated dependencies [ee3b670]
  - @hogsend/core@0.15.0
  - @hogsend/db@0.15.0
  - @hogsend/email@0.15.0
  - @hogsend/plugin-posthog@0.15.0
  - @hogsend/plugin-resend@0.15.0

## 0.14.0

### Minor Changes

- b644a01: Semantic email links — in-email surveys, actions & enrichment.

  `EmailAction` (new in `@hogsend/email`) renders an anchor whose click MEANS
  something: it carries an event name + scalar properties that the engine lifts
  into `tracked_links` at send time (the attributes never reach the inbox) and
  emits through the full ingest pipeline at click time. In-email yes/no
  questions, NPS scores, and one-tap choices become real events that route to
  journeys, persist to `user_events`, and fan out to destinations as the new
  `email.action` outbound type (the PostHog preset captures it under the
  consumer's event name).
  - First answer wins per (send, event name) via a `sem:` idempotency key.
    Answers are confirmed by a deferred task after a ~30s window, so scanner
    click-bursts (SafeLinks/Proofpoint) are judged with the WHOLE burst visible
    — including the scanner's first click — before any answer is recorded.
  - `ctx.waitForEvent` now returns `{ timedOut, properties? }` — the matched
    event's payload, so journeys branch on the answer directly (additive,
    backward compatible) — and accepts an optional `lookback` window that checks
    recent `user_events` first, closing the gap where an answer lands between a
    send (or a previous wait) and the wait being established.
  - `tracked_links` gains nullable `event`, `event_properties`,
    `semantic_emitted_at` columns (expand-only migration 0023). Same-URL links
    carrying different answers no longer collapse into one row.
  - Reserved event namespaces (`email.`/`journey.`/`bucket.`/`contact.`) are
    rejected at send time; semantic properties are scalars-only, size-capped.
  - Outbound catalog grows to 14 events (`email.action`) — engine, CLI mirror,
    and client mirror updated. Seeded PostHog destinations subscribe to it, and
    an existing engine-seeded endpoint is reconciled (missing funnel events
    unioned in) at boot. A failed Hatchet publish now rolls back the
    idempotency claim inside `ingestEvent`, so a transient broker error can't
    permanently consume an answer slot.
  - Scaffold ships a `feedback-checkin` example (semantic yes/no email + journey
    reacting via `waitForEvent` properties).

### Patch Changes

- Updated dependencies [b644a01]
  - @hogsend/core@0.14.0
  - @hogsend/db@0.14.0
  - @hogsend/email@0.14.0
  - @hogsend/plugin-posthog@0.14.0
  - @hogsend/plugin-resend@0.14.0

## 0.13.2

### Patch Changes

- f6ae542: Claim the bare `hogsend` npm name: a new alias package whose bin forwards to `@hogsend/cli`, so `npx hogsend` / `pnpm dlx hogsend upgrade` work without the scope. `@hogsend/cli` now exports `./bin` (and `./package.json`) to support it.
- Updated dependencies [f6ae542]
  - @hogsend/db@0.13.2
  - @hogsend/core@0.13.2
  - @hogsend/email@0.13.2
  - @hogsend/plugin-posthog@0.13.2
  - @hogsend/plugin-resend@0.13.2

## 0.13.1

### Patch Changes

- d632763: Allow a display name in the configured from address: `RESEND_FROM_EMAIL` and `EMAIL_FROM` now accept `Doug at Hogsend <doug@hogsend.com>` as well as a bare address. Sending-domain derivation (test mode, domain status) parses either form.
- Updated dependencies [d632763]
  - @hogsend/db@0.13.1
  - @hogsend/core@0.13.1
  - @hogsend/email@0.13.1
  - @hogsend/plugin-posthog@0.13.1
  - @hogsend/plugin-resend@0.13.1

## 0.13.0

### Minor Changes

- 4d605bd: First-run experience hardening, found by dogfooding a fresh create-hogsend app:
  - `/v1/health` gains a non-breaking `activity` section (24h failed/completed journeys, failed/sent emails) so silent failures are visible; `check-alerts` now surfaces recent failures even with zero alert rules configured; journey run failures get a proper error log line.
  - First boot with an empty `api_keys` table mints an ingest-scoped key and prints it once to the deploy log (opt out with `HOGSEND_BOOTSTRAP_API_KEY=false`) — a template deploy now has a working data-plane credential out of the box.
  - New `hogsend hatchet token` CLI command mints a Hatchet client token headlessly (register/login → tenant → token) against a hatchet-lite instance.
  - Restricted email-provider keys (can send, can't read domains) now warn once with a clear explanation that `HOGSEND_TEST_MODE=auto` is inert, then back off for 6h instead of warning every 40s; a real fetched domain status is never overwritten by the fail-open path.
  - Worker startup logs the registered journey ids (not just a count) so a stale dev worker is visible at a glance.
  - Engine logger's default service name no longer leaks "growthhog-api" into consumer apps.
  - New index on `journey_states.updated_at` (migration 0022) backing the health activity counts.

### Patch Changes

- Updated dependencies [4d605bd]
  - @hogsend/db@0.13.0
  - @hogsend/core@0.13.0
  - @hogsend/email@0.13.0
  - @hogsend/plugin-posthog@0.13.0
  - @hogsend/plugin-resend@0.13.0

## 0.12.2

### Patch Changes

- d9a1a47: Keep the engine version line uniform for the plugin-resend tag-sanitization patch — all engine-line packages move to the same patch version together.
- Updated dependencies [d9a1a47]
- Updated dependencies [c16408c]
  - @hogsend/db@0.12.2
  - @hogsend/core@0.12.2
  - @hogsend/email@0.12.2
  - @hogsend/plugin-posthog@0.12.2
  - @hogsend/plugin-resend@0.12.2

## 0.12.1

### Patch Changes

- ee5a10f: fix: surface provider domains-API failures as 502 with the provider message

  `GET/POST /v1/admin/domain` (and `/verify`) let a provider error — e.g. a
  send-only restricted Resend key that cannot read the domains API — escape as
  an opaque 500. The routes now catch provider failures and return
  `502 { error: "domains request to provider \"resend\" failed: …" }`, which
  `hogsend domain status` and Studio's Setup view render directly, so a
  restricted key tells you exactly what to fix (use a full-access key) instead
  of "Internal Server Error". Found by the live test-mode smoke; the send path
  was already fail-open and unaffected.

  The rest of the engine-line packages bump in lockstep to keep the version
  line uniform; they carry no functional change here.

- Updated dependencies [ee5a10f]
  - @hogsend/db@0.12.1
  - @hogsend/core@0.12.1
  - @hogsend/email@0.12.1
  - @hogsend/plugin-posthog@0.12.1
  - @hogsend/plugin-resend@0.12.1

## 0.12.0

### Minor Changes

- b84092d: feat: zero-to-verified-domain onboarding — create --domain, hogsend dev, domain verification, provider-neutral test mode, agent skills

  The DX-onboarding train: `pnpm create hogsend@latest my-app --domain mysite.com`
  then `hogsend dev` takes a developer from nothing to a running local loop with a
  sending domain wired — and test mode keeps every send safe (redirected to your
  own inbox) until the domain's DNS verifies.

  Core (`@hogsend/core`):
  - **Domains capability contract** (`providers/domains.ts`, new): `DnsRecord`,
    `DomainStatus`, `DomainVerificationState`, and the optional
    `DomainsCapability` (`create`/`get`/`records`/`verify?`). `EmailProvider`
    gains one optional member — `domains?` — whose presence is the capability
    gate; providers without it degrade gracefully everywhere.

  Engine (`@hogsend/engine`):
  - **Domain-status service** (`lib/domain-status.ts`, exposed as
    `client.domainStatus`): the cached `EngineDomainStatus` snapshot every
    surface consumes (admin route, CLI, Studio, mailer). In-memory cache —
    10 min TTL once verified, 60 s while unverified (so test mode auto-exits
    ≤ 60 s after DNS verifies). The per-send path is sync + cache-only and
    **fail-open**: a provider outage can never silently redirect production mail.
  - **Admin domain routes**: `GET /v1/admin/domain` (`?refresh=true` busts the
    cache), `POST /v1/admin/domain` (register), `POST /v1/admin/domain/verify`
    (provider verification pass). 501 `provider_unsupported` when the active
    provider has no domains capability. Provider API keys never leave the server.
  - **Provider-neutral test-mode sends** (`lib/test-mode.ts` + the mailer): with
    `HOGSEND_TEST_MODE=auto` (default), every send is redirected to
    `HOGSEND_TEST_EMAIL ?? STUDIO_ADMIN_EMAIL` while the configured
    `EMAIL_DOMAIN` is unverified — subject prefixed `[TEST → original@…]`, cc/bcc
    dropped, Resend `from` overridden to `onboarding@resend.dev`,
    `email_sends.metadata.originalTo` recorded, structured
    `email.test_mode_redirect` WARN per send plus a one-line banner per
    activate/exit flip. Active-but-unaddressable sends are BLOCKED (recorded as
    failed), never delivered to the real recipient. `auto` only arms when
    `EMAIL_DOMAIN` is set AND the provider supports domains — existing deploys
    are untouched.
  - New env: `EMAIL_DOMAIN`, `HOGSEND_TEST_MODE` (`auto`|`true`|`false`, default
    `auto`), `HOGSEND_TEST_EMAIL`, `POSTMARK_ACCOUNT_TOKEN`.

  CLI (`@hogsend/cli`):
  - **`hogsend dev`** — the one-command local loop: detect/start infra, ensure
    `.env` + auth secret, migrate, spawn API + worker (line-prefixed), wait for
    health, print the URL block (API / Studio / Hatchet / docs) and a
    domain/test-mode status line. Flags: `--cwd`, `--no-worker`, `--no-infra`,
    and `--fire <event>` (sends a test event to the running instance, accepting
    every `events send` option). Ctrl+C tears down the whole process tree
    (SIGTERM, SIGKILL after 5 s).
  - **`hogsend domain add|check|status`** — register the domain through the
    running instance's admin routes, print the DNS records formatted for YOUR
    DNS host (NS-lookup detection: Cloudflare, Vercel, Route 53, GoDaddy,
    Namecheap, Porkbun, Google Domains) with a panel deep link, auto-apply on
    Cloudflare/Vercel when `CLOUDFLARE_API_TOKEN` / `VERCEL_TOKEN` is present
    (CLI-side only), and poll verification every 15 s (`--timeout`, `--once`,
    `--json`).
  - New libs: `lib/dns.ts`, `lib/dns-apply.ts`, `lib/proc.ts`, and
    `lib/setup-steps.ts` (the setup flow extracted so `setup` and `dev` share
    it). `ensureAuthSecret` now also treats `REPLACE_ME…` values as placeholders.
  - **Two new skills**: `hogsend-integrate` (wire an existing product codebase to
    a running instance via `@hogsend/client`) and `hogsend-migrate` (audit +
    dual-write cutover off Loops / Customer.io / Resend Broadcasts) — bringing
    the bundle to 14, with `/llms.txt` + a docs `agents` page as the stable
    agent entrypoints.

  Providers (`@hogsend/plugin-resend`, `@hogsend/plugin-postmark`): both
  implement the optional `domains` capability — Resend via its Domains API
  (create/get/records/verify), Postmark via the account-level Domains/DKIM API
  (requires `POSTMARK_ACCOUNT_TOKEN`; without it the provider still sends, it
  just reports `supported: false`).

  Studio (`@hogsend/studio`): a new `/setup` view renders the
  `EngineDomainStatus` — domain, per-record DNS state, and the test-mode block.

  Scaffold (`create-hogsend`): a `--domain <domain>` flag (and interactive
  prompt) writes `EMAIL_FROM=hello@<domain>` + `EMAIL_DOMAIN=<domain>` into
  `env.example` so the bootstrap-copied `.env` inherits them; with no app-name
  positional the name defaults to the first domain label. `env.example` gains
  the commented "Sending domain" + test-mode block; the README leads with
  `hogsend dev`; the two new skills ship in `.claude/skills/`.

  The rest of the engine-line packages bump in lockstep to keep the version line
  uniform (release-doctor invariant); they carry no functional change here.

### Patch Changes

- Updated dependencies [b84092d]
  - @hogsend/db@0.12.0
  - @hogsend/core@0.12.0
  - @hogsend/email@0.12.0
  - @hogsend/plugin-posthog@0.12.0
  - @hogsend/plugin-resend@0.12.0

## 0.11.0

### Minor Changes

- 39db4fa: feat: secure Studio auth — close public sign-up, CLI-first + env-bootstrap first admin, self-service reset

  Closes the first-run land-grab on the Studio admin by removing the create path
  from the network entirely, and adds two recovery paths — modelled on how
  PostHog/GitLab/Rails (shell management commands) and Supabase (env-provisioned
  admin + email reset) ship admin recovery. There is **no unauthenticated network
  path that creates any user**.

  Engine (`@hogsend/engine`):
  - **Public sign-up disabled** (`lib/auth.ts` `disableSignUp: true`). In
    better-auth 1.6.11 the check lives inside the sign-up endpoint handler, so
    `POST /api/auth/sign-up/email` returns `400 EMAIL_PASSWORD_SIGN_UP_DISABLED`
    for everyone AND the in-process `auth.api.signUpEmail` is blocked too. Login
    (`sign-in/email`) and the password-reset endpoints are untouched.
  - **Shared admin-create primitive** (`lib/create-admin.ts`, new export
    `createAdminUser` via the narrow `@hogsend/engine/create-admin` subpath). Mints
    via better-auth's internal adapter (scrypt-identical to the running app, not
    subject to `disableSignUp`) — `ctx.password.hash` + `createUser` +
    `createAccount`. One scrypt-correct implementation shared by the CLI and the
    boot bootstrap; no raw SQL password writes.
  - **Boot-time env bootstrap** (`lib/bootstrap-admin.ts`, new export
    `bootstrapAdminFromEnv`, called from the API process after the schema-check
    boot guard). When `STUDIO_ADMIN_EMAIL` is set AND the `user` table is empty,
    the API mints that admin on boot. Password from `STUDIO_ADMIN_PASSWORD` if set
    (never logged), else auto-generated and printed ONCE to the server log ("save
    this, shown once" — the single intended secret-logging exception). Idempotent
    (only on a zero-user DB) and race-safe across replicas (a unique-violation on
    the loser is treated as already-created).
  - **Self-service password reset** (`lib/reset-email.ts`, new export
    `sendResetPasswordEmail`; `lib/auth.ts` new `SendResetPasswordFn`). Wires
    better-auth's `request-password-reset`/`reset-password` to the engine mailer
    with a dependency-free, self-contained reset email (no consumer template
    required). Tokens are single-use, 15-minute TTL, constant-time compared
    (better-auth internals); a reset revokes existing sessions. Delivery failures
    resolve silently to preserve better-auth's neutral, no-enumeration response and
    never log the reset URL/token; a missing provider steers the operator to the
    CLI `reset`.
  - **Shared cross-replica auth rate limiting.** better-auth's `secondaryStorage`
    is wired (`lib/redis.ts`, new exports `createRedisSecondaryStorage`,
    `AuthSecondaryStorage`, `getRedisIfConnected`) to the engine's existing shared
    Redis singleton, flipping rate-limit storage to `secondary-storage` so the
    sign-in / request-password-reset counters are shared across replicas and
    survive restarts. Only wired when `REDIS_URL` is set; degrades to a no-op on
    any Redis fault.
  - New env: `STUDIO_ADMIN_EMAIL`, `STUDIO_ADMIN_PASSWORD` (first-admin
    bootstrap), `BETTER_AUTH_TRUSTED_ORIGINS` (so a remotely served Studio origin
    can reach the auth endpoints). The old `STUDIO_SETUP_TOKEN` is removed (the
    web setup-token gate and `lib/setup-token.ts` are gone).

  CLI (`@hogsend/cli`):
  - **`hogsend studio admin <create|reset|list>`** — a shell-gated create +
    recovery primitive (no HTTP, no running API). Gated by holding `DATABASE_URL` +
    `BETTER_AUTH_SECRET`, read from the environment only (not a `.env` file).
    `create` uses the shared `createAdminUser` (internal adapter; public sign-up is
    closed). Every password write goes through better-auth's server API (scrypt) —
    never raw SQL, never plaintext at rest, never logged. `list` selects only
    non-secret columns.

  Studio (`@hogsend/studio`): the web is **login + forgot/reset only** — the
  setup-mode create form and the `signUp` export are removed. The zero-users state
  renders a read-only info card pointing the operator at `hogsend studio admin
create` / the `STUDIO_ADMIN_EMAIL` env bootstrap, with a reload button — no way
  to create a user over the network.

  Scaffold (`create-hogsend`): `.env.example` gains commented `STUDIO_ADMIN_EMAIL`
  / `STUDIO_ADMIN_PASSWORD` placeholders (no `STUDIO_SETUP_TOKEN`); a
  `studio:admin` package.json script (`node --env-file=.env … hogsend studio admin
create`, loading `.env` the same way `dev` does); and an interactive, skippable
  "create your first Studio admin" step in `bootstrap.ts`.

  The rest of the engine-line packages bump in lockstep to keep the version line
  uniform (release-doctor invariant); they carry no functional change here.

### Patch Changes

- Updated dependencies [39db4fa]
  - @hogsend/db@0.11.0
  - @hogsend/core@0.11.0
  - @hogsend/email@0.11.0
  - @hogsend/plugin-posthog@0.11.0
  - @hogsend/plugin-resend@0.11.0

## 0.10.0

### Minor Changes

- 4153964: feat(email): provider-neutral EmailEvent + HTML-only send wire

  The breaking contract change that makes "the EmailProvider is the swappable
  wire" actually true. The provider contract in `@hogsend/core` no longer
  traffics in Resend's wire shapes.

  What changed (compile-caught, plus one deprecated alias for handler bodies):
  - **`EmailEvent` replaces the Resend-shaped webhook union.**
    `verifyWebhook`/`parseWebhook` now return a provider-neutral `EmailEvent`
    (`{ type, messageId, recipients, occurredAt, bounce?, click?, raw }`,
    `email.` event-type prefix kept). `verifyWebhook` MAY be async. New
    `WebhookHandshakeSignal` lets a provider 200 a non-status handshake
    (SNS confirm, Postmark subscription change) without the route sniffing the
    body.
  - **HTML-only send wire.** `SendEmailOptions`/`BatchEmailItem` drop
    `react?: ReactElement` — `html` is now required, `text` optional. The engine
    ALWAYS renders React → HTML itself before `provider.send`. React Email stays
    first-class for template authoring AND Studio preview; only the provider wire
    is HTML. `@hogsend/core` no longer depends on React.
  - **Neutral tagging.** The provider wire keeps a neutral
    `tags?: Array<{ name; value }>` — the most portable shape (SES uses it
    verbatim; Postmark maps first → `Tag` + all → `Metadata`; Resend passes it
    through). The higher-level engine send API (`EmailServiceSendOptions.tags`,
    `POST /v1/emails`) is unchanged.
  - **New opt-in provider `@hogsend/plugin-postmark`.** Postmark support behind
    `createPostmarkProvider` / `EMAIL_PROVIDER=postmark` — native open/click
    tracking forced off (first-party is sovereign), fail-closed webhook auth. It
    is an `optionalDependency` of the engine (guarded dynamic import gated on
    `POSTMARK_SERVER_TOKEN`), so the engine installs/ships fine without it. NOTE:
    its FIRST npm publish must be MANUAL — CI cannot create a brand-new
    `@hogsend/*` package.
  - **Bounce normalization + suppression.** `dispatchWebhook` reads `EmailEvent`
    fields and persists `bounce.class → bounceType`, `bounce.reason →
bounceReason`. Auto-suppression now fires ONLY on `class === 'permanent'`;
    transient/soft bounces are RECORDED as `email.bounced` (class `transient`) but
    do NOT increment the suppression counter — the old `delivery_delayed` no-op is
    gone. `handleBounce`/`handleComplaint` iterate ALL `event.recipients`
    (de-duped, capped at 100 to avoid a fan-out mass-suppression).
  - **Per-provider secrets.** The mailer-level `EmailServiceConfig.webhookSecret`
    hard-gate is removed; each provider owns its own webhook secret at
    construction. The webhook route resolves the provider, verifies, and hands
    `handleWebhook(event, providerId)` an already-verified `EmailEvent`.
  - **Tracking sovereignty.** At boot, if the active provider declares
    `capabilities.nativeTracking: true` (Resend), the engine logs a WARN that
    account-level native tracking must be disabled (first-party is the source of
    truth). The outbound-echo suppression for provider open/click is retained.

  **Escape hatch (one minor):** `LegacyResendWebhookEvent` (= the frozen Resend
  union) is shipped `@deprecated`. A `webhookHandler` body that still reads the
  old nested shape can cast `event.raw as LegacyResendWebhookEvent` while
  migrating to `EmailEvent` fields (`event.messageId`, `event.bounce`,
  `event.recipients`). The old `WebhookEvent`/`WebhookEventType` exports remain
  `@deprecated` for one minor and are removed the following minor.

### Patch Changes

- Updated dependencies [4153964]
  - @hogsend/core@0.10.0
  - @hogsend/plugin-resend@0.10.0
  - @hogsend/db@0.10.0
  - @hogsend/email@0.10.0
  - @hogsend/plugin-posthog@0.10.0

## 0.9.0

### Minor Changes

- 7229385: feat: outbound destinations on the delivery spine (PostHog/Segment/Slack)

  Turns the durable outbound webhook spine into a fan-out engine: a new
  `kind` column on `webhook_endpoints` selects a delivery-time TRANSFORM adapter,
  so a keyed destination (PostHog, Segment, Slack, or a code-defined
  `defineDestination()`) reuses ALL the existing retry/backoff/DLQ/reaper/CAS
  machinery — only the per-vendor HTTP projection differs. The default
  `kind="webhook"` signed Standard-Webhooks POST is byte-identical to before.
  `@hogsend/client` and `@hogsend/engine` move together on this version line so
  the SDK types can never describe a server response shape the engine does not
  yet return.

  ## Consumer-visible behavioral changes (read before upgrading)
  - **BREAKING: `ctx.posthog.capture` and `ctx.identify` were REMOVED from the
    journey context.** These were single-vendor, fire-and-forget PostHog shims;
    they no longer exist on `JourneyContext` (`@hogsend/core`). Now that PostHog is
    just one outbound DESTINATION among many, the journey context exposes only
    vendor-neutral orchestration primitives (`sleep`, `sleepUntil`, `when`,
    `waitForEvent`, `checkpoint`, `trigger`, `guard`, `history`). To send the
    lifecycle catalog (`contact.*`, `email.*`, `journey.completed`, `bucket.*`) to
    PostHog/Segment/Slack/a CRM, configure an outbound destination. For a custom
    journey signal, fire `ctx.trigger()` (it joins the internal pipeline) and
    capture it where you detect it via your app's PostHog SDK. The `PostHogService`
    provider itself is unchanged and still load-bearing for the identity PULL
    (`getPersonProperties` → timezone resolution) and the opt-in
    `bucket.syncToPostHog` person-property mirror.

  - **Open/click are now PER-HIT, not first-touch.** Previously `email.opened` /
    `email.clicked` emitted exactly ONCE per send (a first-touch gate plus a
    per-send `dedupeKey` of `email.opened:<id>` / `email.clicked:<id>`). They now
    emit on EVERY open and EVERY click with NO `dedupeKey`, so every hit is a
    distinct delivery to every subscribed endpoint. This is intentional — every
    destination must receive every engagement event — and it is the right shape
    for product-analytics destinations (PostHog/Segment per-hit funnels). The
    per-delivery wire bytes for `kind="webhook"` subscribers are UNCHANGED, but a
    live subscriber to `email.opened` / `email.clicked` will now receive many
    deliveries per send instead of one. This is defensible under the documented
    at-least-once + `Webhook-Id` dedup model (each delivery still carries a unique
    `Webhook-Id`), but it is NOT a no-op for existing production endpoints
    subscribed to those two events — size your consumer + dedup accordingly. The
    row-level `emailSends.openedAt` / `clickedAt` first-touch state is unchanged.

  - **`@hogsend/client` outbound-webhook return types gained nullability** to
    model keyed destinations (which carry no signing secret). `WebhookEndpoint.secretPrefix`
    is now `string | null` (null for `kind !== "webhook"`), and
    `CreatedWebhookEndpoint` is now `WebhookEndpoint & { secret?: string }` (the
    full secret is present only for `kind="webhook"`). Under `strictNullChecks`,
    consumer code that read `endpoint.secretPrefix` as a non-null `string`, or
    `created.secret` as a guaranteed `string` on the create/rotate "store it now"
    flow, will get a TS error — narrow before use (the secret is still always
    present for `kind="webhook"` creates at runtime). This ships in lockstep with
    the engine route change that makes the server actually return those nulls.

  - **The admin `kind` enum now accepts every shipped preset.** `POST`/`PATCH
/v1/admin/webhooks` previously rejected `kind` values other than
    `"webhook"`/`"posthog"` with a 400; it now accepts any shipped preset id
    (`webhook`, `posthog`, `segment`, `slack`), derived from `PRESET_DESTINATIONS`
    so the catalog stays the single source of truth. This makes the
    admin-API / `hs.webhooks` SDK path documented in the destinations skill +
    `env.example` actually reachable for `segment`/`slack` endpoints (a `kind`
    whose transform is not registered at delivery still DLQs as a config error).

  ## What's new
  - `defineDestination()` + a `DestinationRegistry`, threaded into
    `createHogsendClient({ destinations })` and `createWorker`. Four shipped
    presets: `webhook` (default), `posthog`, `segment`, `slack`.
  - `ENABLED_DESTINATION_PRESETS` env (csv / `*` / `none`) selects which optional
    presets register; `webhook` + `posthog` are always on. Destination credentials
    are per-endpoint in `webhook_endpoints.config`, never env vars.
  - `ENABLE_POSTHOG_DESTINATION` auto-seeds one `kind="posthog"` endpoint on the
    email funnel so the full email lifecycle fans out to PostHog DURABLY.
  - A new `hogsend-authoring-destinations` skill.

### Patch Changes

- Updated dependencies [7229385]
  - @hogsend/db@0.9.0
  - @hogsend/core@0.9.0
  - @hogsend/email@0.9.0
  - @hogsend/plugin-posthog@0.9.0
  - @hogsend/plugin-resend@0.9.0

## 0.8.0

### Minor Changes

- e2e254c: feat: outbound webhooks + integration presets

  Adds a Svix-style HMAC-signed outbound webhook stream — a 12-event catalog,
  managed endpoints (`/v1/admin/webhooks` CRUD + rotate-secret + test), and
  durable delivery (per-endpoint retry/backoff, dead-letter, and a 1-minute
  reaper that re-drives due retries and recovers orphaned `sending` rows). The
  `hs.webhooks.*` client resource ships with `verifyHogsendWebhook` (svix +
  node:crypto fallback), and the CLI gains a `hogsend webhooks` command.

  Adds inbound integration presets (Clerk, Supabase `auth.users`, Stripe,
  Segment) as `defineWebhookSource` presets, enabled by env. The webhook-source
  auth contract is widened to a discriminated union with a fail-closed
  `signature` scheme (svix / Stripe `node:crypto` / generic HMAC-hex), and the
  route reads the raw body once so signatures verify against the exact bytes.

  All engine-line packages move together on the version line so the scaffold's
  caret pins keep resolving.

### Patch Changes

- Updated dependencies [e2e254c]
  - @hogsend/db@0.8.0
  - @hogsend/core@0.8.0
  - @hogsend/email@0.8.0
  - @hogsend/plugin-posthog@0.8.0
  - @hogsend/plugin-resend@0.8.0

## 0.7.0

### Minor Changes

- Front door: public data-plane API + client SDK.

  Adds the public `/v1` data plane — `contacts` (upsert/find/delete), `events`,
  `emails` (transactional), `lists`, and `campaigns` (broadcast to a list or
  bucket) — behind an API key with a new orthogonal `ingest` scope, plus the new
  `@hogsend/client` SDK. Identity gains email/anonymous keys with a real
  merge/alias resolver (anonymous→identified). Lists are code-defined over the
  existing preference store; campaigns are durable, idempotent, preference-checked
  broadcasts. The CLI moves onto the engine version line and gains write commands.

  The unauthenticated `POST /v1/ingest` is removed — use `POST /v1/events`.
  Event properties no longer merge onto the contact: `contactProperties` write to
  the contact, `eventProperties` to the event (trigger/exit conditions).

### Patch Changes

- Updated dependencies
  - @hogsend/db@0.7.0
  - @hogsend/core@0.7.0
  - @hogsend/email@0.7.0
  - @hogsend/plugin-posthog@0.7.0
  - @hogsend/plugin-resend@0.7.0

## 0.6.0

### Minor Changes

- cd86e13: Bucket lifecycle: colocated reactions + member access on `defineBucket`
  - Typed transition refs `bucket.entered` / `bucket.left` (literal-typed off the
    bucket's own id) usable directly as journey `trigger` / `exitOn` values.
  - Colocated reactions `bucket.on("enter" | "leave" | "dwell", opts?, handler)`
    that desugar to tagged durable journeys with the full `JourneyContext`.
  - `dwell` reactions driven by the reconcile cron over the existing active
    population, with a historical `dwellAnchorAt` derived during backfill so dwell
    fires for the genuinely long-dwelling population on first deploy.
  - Member access `bucket.count()` / `has()` / `members()` / `membersIterator()`.
  - Studio groups generated reactions under their bucket via `sourceBucketId`.

  Deprecates (kept for one release) the hand-maintained `BucketId` union and the
  `bucketEntered` / `bucketLeft` string helpers in favour of the typed refs. The
  scaffold drops the re-widening `DefinedBucket[]` annotation so literal ids infer.

### Patch Changes

- Updated dependencies [cd86e13]
  - @hogsend/core@0.6.0
  - @hogsend/db@0.6.0
  - @hogsend/email@0.6.0
  - @hogsend/plugin-posthog@0.6.0
  - @hogsend/plugin-resend@0.6.0

## 0.5.0

### Minor Changes

- 8e7d7a2: Add engine-owned, TTY-aware boot output. On an interactive `pnpm dev` the API and worker now print a minimal branded banner — magenta badge, `engine` + `api` versions, loaded journeys·buckets·templates, schema status, and the API/Docs/Studio/Guides links plus a next-step hint. In production, CI, and tests they instead emit a single structured `… ready` log line, so log scraping is unchanged. The previously-scattered registry/studio/server boot logs drop to `debug`, making the banner the single source of truth on startup.

  New public exports: `reportApiReady`, `reportWorkerReady`, `getEngineVersion`. The running engine version is read at runtime from the package manifest (adds a `./package.json` entry to `exports`), falling back to `"unknown"` only if that read ever fails.

- f4e604e: Relocate the capability-provider contracts to `@hogsend/core`. The `EmailProvider`
  and `PostHogService` interfaces (and their supporting types — `SendEmailOptions`,
  `BatchEmailItem`, `SendResult`, `WebhookEvent`, `WebhookEventType`,
  `WebhookHandlerMap`, `CaptureOptions`) now live in `@hogsend/core` and are
  re-exported from `@hogsend/engine` as the canonical author import. The vendor
  plugins (`@hogsend/plugin-resend`, `@hogsend/plugin-posthog`) re-export them
  unchanged, so existing imports keep working — no breaking changes. A custom email
  provider now implements `import type { EmailProvider } from "@hogsend/engine"`
  (the contract no longer lives inside the Resend package). See
  `docs/adr/0001-provider-boundary.md`.

  Also makes the injected provider/analytics instances load-bearing: a swapped
  `opts.analytics` is now honored in journey context, the bucket→PostHog sync, and
  worker shutdown (previously these bypassed it via the module singleton), and the
  built-in `send-email` task and alert notifications now deliver through the
  injected `EmailProvider` instead of constructing a raw Resend client — so a
  swapped provider takes effect everywhere. The `send-email` task no longer
  double-retries on top of the provider's own retry loop.

- cdc7743: Surface worker connectivity. The worker now publishes a TTL'd Redis heartbeat, and `GET /v1/health` reports a `components.worker` status (`up`/`down` + `lastSeenAt`) derived from it — so the API and Studio can tell whether a worker is actually connected, instead of journeys silently not firing when no worker is running. The field is informational and does **not** affect the API's own `status` (the worker is a separate service, so its absence must not fail the API healthcheck). Best-effort: a Redis-less deploy reads `worker.status: "down"` and never crashes the worker.

### Patch Changes

- Updated dependencies [f4e604e]
- Updated dependencies [f4e604e]
  - @hogsend/core@0.5.0
  - @hogsend/plugin-resend@0.5.0
  - @hogsend/plugin-posthog@0.5.0
  - @hogsend/db@0.5.0
  - @hogsend/email@0.5.0

## 0.4.0

### Minor Changes

- 0db58c6: Add `ctx.waitForEvent({ event, timeout })` — a durable journey primitive that pauses a journey until the enrolled user emits a specific event (or a timeout elapses), then resumes. The wait is user-scoped and forward-looking; an `exitOn` match (or cancellation) during the wait aborts the run cleanly via `JourneyExitedError`, marks the state `"exited"`, and cancels the in-flight Hatchet run so no post-wait side effects fire. Also hardens `exitOn` to cancel suspended `ctx.sleep`/`ctx.waitForEvent` runs instead of letting them resume after exit.

### Patch Changes

- Updated dependencies [0db58c6]
- Updated dependencies [0db58c6]
  - @hogsend/db@0.4.0
  - @hogsend/email@0.4.0
  - @hogsend/plugin-posthog@0.4.0
  - @hogsend/plugin-resend@0.4.0
  - @hogsend/core@0.4.0

## 0.3.0

### Minor Changes

- aac7394: Buckets feature-complete — fluent criteria builder, dormancy joins, and a journey-aligned `entryLimit` rename

  Rounds the Buckets primitive out to a complete dynamic-membership feature and aligns its vocabulary with journeys.

  **BREAKING (cheap now, at ~zero adoption): `reentry` → `entryLimit`.** `BucketMeta.reentry`/`reentryPeriod` are renamed to `entryLimit`/`entryPeriod` to match `defineJourney` exactly (same `"once" | "once_per_period" | "unlimited"` values). The `/v1/admin/buckets` responses use the new keys too. Rename the field in your `defineBucket` calls. Note: on a bucket, `entryLimit` throttles the emitted `bucket:entered` _event_ — membership itself is always live (it re-computes every time criteria match); the journey a bucket triggers has its own `entryLimit` for enrollment.
  - `@hogsend/core` — `defineBucket` `criteria` now accepts a fluent builder
    `(b) => b.all(b.event(X).exists(), b.event(X).within(days(7)).notExists())`
    alongside the declarative `ConditionEval` tree. It runs once at definition time
    and returns the same canonical data, so registry indexes, schema validation,
    the reconcile cron, and Studio are unaffected. The declarative form still works.
  - `@hogsend/engine` — absence-shaped buckets auto-enable the cron join path so
    lapsed-active "went dormant" buckets materialize ongoing without a config flag
    (opt out with `reconcileJoins: false`); single-event and composite absence
    joins are bounded by an exists-ever floor that excludes never-active users.
    Precise `entryLimit: "once_per_period"` — the `bucket:entered:<id>` emit is
    suppressed until `entryPeriod` has elapsed since the most-recent prior leave
    (membership + `entryCount` still advance; an undefined `entryPeriod` emits as
    before). **Boot-time backfill now actually fires** — it was previously placed
    after the blocking `worker.start()` and never ran; it is now triggered before
    the listener (fire-and-forget) so new/changed buckets seed existing matching
    contacts on deploy (silently, no `bucket:entered`), with entry-count and
    live-contact parity. Registering `kind:"manual"` throws at startup
    (`not implemented in v1`) instead of registering a silently-inert bucket.
  - `@hogsend/studio` — the bucket detail panel surfaces `maxDwell` as a
    `Time-boxed · <dwell>` badge.
  - `create-hogsend` — the scaffold's example bucket uses `entryLimit`.

  No new migration — `max_dwell_at`, `left_at`, and `criteria_hash` already exist.
  The canonical `went-dormant` example is now a lapsed-active composite (active at
  some point, but not in the last 7 days), so it excludes never-active signups.

  Hardening (from a full pre-release review): the cron join path is gated by
  `entryLimit` (no re-emit on every tick after re-dormancy); a brand-new absence
  bucket does NOT blast historically-dormant users into journeys (the cron join
  path waits for the first-time backfill to claim them silently); the safe absence
  shapes (single-event `not_exists within` and the lapsed-active composite) join
  via an exact set-based query (no per-member starvation), and other absence
  composites require an explicit `reconcileJoins: true`; backfill and cron agree on
  never-active exclusion; composite backfill is keyset-paged. Deferred to 0.3.1
  (non-gating): parallelizing the per-event candidate evaluation on the ingest hot
  path, and dedicated indexes (`user_events(event, occurred_at, user_id)` and an
  `entryLimit` cooldown index).

### Patch Changes

- Updated dependencies [aac7394]
  - @hogsend/core@0.3.0

## 0.2.0

### Minor Changes

- 31e5ed7: Add Buckets — first-class, code-defined segments with real-time membership

  `defineBucket()` introduces named membership groups as a peer primitive to
  journeys. A user joins a bucket the moment their data satisfies its criteria and
  leaves when it stops; each transition emits `bucket:entered` / `bucket:left`
  (plus per-bucket aliases `bucket:entered:<id>` / `bucket:left:<id>`) through the
  ingest pipeline, so a bucket join/leave can trigger a journey via the journey's
  `trigger.event` (Hatchet `onEvents`). Criteria reuse the existing `@hogsend/core`
  condition engine.
  - `@hogsend/core` — `BucketMeta`, `bucketMetaSchema`, and `BucketRegistry`
    (event/property indexes for candidate narrowing).
  - `@hogsend/db` — `bucket_memberships` (re-entry-safe partial unique active
    index) and `bucket_configs` tables on the engine migration track.
  - `@hogsend/engine` — `defineBucket`, real-time inclusion/exclusion evaluation
    inside the ingest pipeline (recursion-guarded, transition-only emission), an
    engine-owned cron reconciliation for time-based/absence leaves, opt-in
    fast-expiry timers, an unconditional `maxDwell` membership TTL (force-leave N
    after joining regardless of criteria; re-entry governed by `reentry`), backfill
    - criteria-change re-evaluation, admin routes (`/v1/admin/buckets`), an optional
      off-by-default PostHog person-property sync, and `buckets` / `ENABLED_BUCKETS`
      wiring on `createHogsendClient` and `createWorker`.
  - `@hogsend/studio` — an observe-only Buckets view (size, enter/leave over time,
    which journeys a bucket feeds).
  - `create-hogsend` — the scaffold template ships a `src/buckets/` example and the
    client/worker wiring.

  All changes are additive; existing journeys, the engine factories, and consumer
  types are unaffected. Consumers pick up a new engine-track migration applied by
  the standard pre-deploy `db:migrate`.

### Patch Changes

- Updated dependencies [31e5ed7]
  - @hogsend/core@0.2.0
  - @hogsend/db@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [3601a18]
  - @hogsend/email@0.1.0
  - @hogsend/plugin-posthog@0.1.0
  - @hogsend/plugin-resend@0.1.0

## 0.1.0

### Minor Changes

- 94a0bd4: Timezone-aware scheduling, send windows, and per-recipient frequency capping.
  - **`createHogsendClient({ defaults })`** — new `defaults.timezone` (global fallback IANA tz), `defaults.sendWindow` (quiet-hours window auto-applied by `ctx.when`), and `defaults.frequencyCap` (per-recipient send cap enforced in the mailer; "transactional" exempt by default).
  - **`ctx.when(...)`** on the journey context — resolves a send instant in the recipient's timezone and snaps it inside the configured send window.
  - **Timezone resolution** — new `resolveTimezone` / `resolveTimezoneWithSource` / `setContactTimezone` (`@hogsend/engine`) with a precedence chain (explicit → PostHog person props → `contacts.timezone` cache → global default), plus explicit-tz validation.
  - **`@hogsend/core/schedule`** — new public schedule module (window/time/tz resolvers).
  - **`isFrequencyCapped`** + `FrequencyCapConfig` / `FrequencyCapWindow` exports.

  Includes additive migration `0009` (expand-only): a nullable `contacts.timezone` column and an `email_sends` frequency-cap index. **After upgrading, run `db:migrate`** — the boot guard reports `schema.engine.inSync` until applied. No backfill required (the tz column is an opportunistic cache below PostHog/properties in precedence).

### Patch Changes

- Updated dependencies [94a0bd4]
  - @hogsend/db@0.1.0
  - @hogsend/core@0.1.0
