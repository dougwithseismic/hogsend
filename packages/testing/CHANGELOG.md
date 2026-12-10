# @hogsend/testing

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
  - @hogsend/core@0.70.0
  - @hogsend/email@0.70.0
  - @hogsend/engine@0.70.0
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
- Updated dependencies [e9375e2]
  - @hogsend/core@0.69.0
  - @hogsend/email@0.69.0
  - @hogsend/sms@0.69.0
  - @hogsend/engine@0.69.0

## 0.68.0

### Minor Changes

- c5bf01c: Add `hogsend simulate <journeyId>`: runs one journey from the app through
  `@hogsend/testing` on a virtual clock and prints its timeline (enrollment,
  waits and how they resumed, checkpoints, sends, triggers, guard skips, final
  status). Inputs come from `--user`/`--user-id`/`--email`, repeatable
  `--event "<after>:<event>[:<json props>]"`, `--scenario <file.json>` or
  `--all-scenarios <dir>`; output is `--format text`, `markdown` or `json`. It
  needs `@hogsend/testing` installed in the app.
  - A run starts at the current time unless `--now` or the scenario's `now` sets
    it. Dates must be ISO 8601; a value without an offset is read as UTC.
  - A run stops after 720h of virtual time (`--until <duration>` or scenario
    `until` changes it). A journey still waiting there is reported as `running`
    and exits 0. A run over 10,000 timeline entries fails, and the command is
    stopped after 60 seconds of wall-clock time (`--timeout <seconds>`).
  - The journeys run in a child process with a clean environment: provider
    credentials in the shell (PostHog, Resend, Postmark, Twilio, connector and
    webhook secrets) are not passed, and the database, Redis and Hatchet
    settings are placeholders. Ctrl-C stops the child.
  - A scenario that cannot be run is reported (in `errors` for json) without
    hiding the other scenarios. The command exits 1 when a simulated journey
    throws or a scenario cannot be run.

  `@hogsend/testing` adds `simulateJourney(journey, scenario, { force?, maxSteps? })`,
  which returns that report as JSON, and exports `createScenarioTest()`,
  `JourneyHorizonError` and `JourneyStepBudgetError`. Harness options gain
  `until` (`run()` rejects with `JourneyHorizonError` at the horizon) and
  `maxTimelineEntries`. Scenario rows accept `until`, `subscribed`, `guard`,
  `history`, `entry` and `variants`.

  The harness timeline is more detailed, so tests that assert the exact
  timeline (`toEqual` on `test.timeline` or `effects.waits`, or snapshots) will
  need updating: waits now carry their planned `durationMs` (and `sleepUntil`
  its `until` target), `ctx.variant` adds one `variant` entry per key per run,
  sends carry an explicit `idempotencyLabel` when one was passed, the
  `TimelineEntry["type"]` union includes `variant`, and a wait outcome can be
  `horizon`.

### Patch Changes

- Updated dependencies [e786d31]
- Updated dependencies [e786d31]
- Updated dependencies [d977e1d]
- Updated dependencies [497b148]
- Updated dependencies [9e41430]
- Updated dependencies [d977e1d]
- Updated dependencies [184a319]
  - @hogsend/core@0.68.0
  - @hogsend/email@0.68.0
  - @hogsend/sms@0.68.0
  - @hogsend/engine@0.68.0

## 0.67.0

### Minor Changes

- 8a09968: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [8a09968]
- Updated dependencies [73e44a3]
- Updated dependencies [ccc521f]
  - @hogsend/email@0.67.0
  - @hogsend/sms@0.67.0
  - @hogsend/core@0.67.0
  - @hogsend/engine@0.67.0

## 0.66.0

### Minor Changes

- 15533c3: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [15533c3]
- Updated dependencies [df68b0e]
- Updated dependencies [33027ab]
  - @hogsend/core@0.66.0
  - @hogsend/email@0.66.0
  - @hogsend/sms@0.66.0
  - @hogsend/engine@0.66.0

## 0.65.0

### Minor Changes

- 0a92abd: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [bc1e9d6]
- Updated dependencies [a537c4c]
- Updated dependencies [b1223b8]
- Updated dependencies [dc6619c]
- Updated dependencies [a7d1576]
- Updated dependencies [2ab4693]
- Updated dependencies [5f1127c]
- Updated dependencies [0a92abd]
- Updated dependencies [531529a]
- Updated dependencies [f382009]
  - @hogsend/engine@0.65.0
  - @hogsend/core@0.65.0
  - @hogsend/email@0.65.0
  - @hogsend/sms@0.65.0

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
  - @hogsend/engine@0.64.0
  - @hogsend/core@0.64.0
  - @hogsend/email@0.64.0
  - @hogsend/sms@0.64.0

## 0.63.0

### Minor Changes

- a61adc0: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [a61adc0]
  - @hogsend/core@0.63.0
  - @hogsend/email@0.63.0
  - @hogsend/engine@0.63.0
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
  - @hogsend/engine@0.62.0
  - @hogsend/core@0.62.0
  - @hogsend/email@0.62.0
  - @hogsend/sms@0.62.0

## 0.61.0

### Minor Changes

- b8429d6: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [b8429d6]
- Updated dependencies [b8429d6]
  - @hogsend/core@0.61.0
  - @hogsend/email@0.61.0
  - @hogsend/sms@0.61.0
  - @hogsend/engine@0.61.0

## 0.60.0

### Minor Changes

- 76da7e4: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [76da7e4]
- Updated dependencies [76da7e4]
- Updated dependencies [8e2e098]
  - @hogsend/email@0.60.0
  - @hogsend/sms@0.60.0
  - @hogsend/core@0.60.0
  - @hogsend/engine@0.60.0

## 0.59.0

### Minor Changes

- 84c0fe9: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [84c0fe9]
- Updated dependencies [84c0fe9]
  - @hogsend/core@0.59.0
  - @hogsend/email@0.59.0
  - @hogsend/sms@0.59.0
  - @hogsend/engine@0.59.0

## 0.58.0

### Minor Changes

- aa24d2a: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [aa24d2a]
  - @hogsend/core@0.58.0
  - @hogsend/email@0.58.0
  - @hogsend/engine@0.58.0
  - @hogsend/sms@0.58.0

## 0.57.0

### Minor Changes

- baa18a2: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [baa18a2]
- Updated dependencies [ac82f01]
- Updated dependencies [199f4b2]
- Updated dependencies [f118017]
- Updated dependencies [baa18a2]
- Updated dependencies [dab3005]
- Updated dependencies [8bc5420]
- Updated dependencies [dab3005]
- Updated dependencies [dab3005]
  - @hogsend/engine@0.57.0
  - @hogsend/core@0.57.0
  - @hogsend/email@0.57.0
  - @hogsend/sms@0.57.0

## 0.56.0

### Minor Changes

- 0a453d3: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [0a453d3]
- Updated dependencies [0a453d3]
  - @hogsend/core@0.56.0
  - @hogsend/email@0.56.0
  - @hogsend/sms@0.56.0
  - @hogsend/engine@0.56.0

## 0.55.0

### Minor Changes

- 8e57f4d: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [8e57f4d]
- Updated dependencies [8e57f4d]
- Updated dependencies [8e57f4d]
  - @hogsend/engine@0.55.0
  - @hogsend/core@0.55.0
  - @hogsend/email@0.55.0
  - @hogsend/sms@0.55.0

## 0.54.0

### Minor Changes

- b62877a: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [b62877a]
- Updated dependencies [b62877a]
  - @hogsend/email@0.54.0
  - @hogsend/sms@0.54.0
  - @hogsend/core@0.54.0
  - @hogsend/engine@0.54.0

## 0.53.0

### Minor Changes

- 53757e3: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [53757e3]
- Updated dependencies [53757e3]
  - @hogsend/core@0.53.0
  - @hogsend/email@0.53.0
  - @hogsend/sms@0.53.0
  - @hogsend/engine@0.53.0

## 0.52.1

### Patch Changes

- 3b63180: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.
- Updated dependencies [3b63180]
- Updated dependencies [3b63180]
  - @hogsend/core@0.52.1
  - @hogsend/email@0.52.1
  - @hogsend/sms@0.52.1
  - @hogsend/engine@0.52.1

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
  - @hogsend/email@0.52.0
  - @hogsend/sms@0.52.0
  - @hogsend/core@0.52.0
  - @hogsend/engine@0.52.0

## 0.51.0

### Minor Changes

- 6242b49: Keep the engine version line uniform: bump every engine-line package (and the
  `create-hogsend` scaffolder) alongside the change(s) above, so all `@hogsend/*`
  publish on one version and the scaffold's `^{{ENGINE_VERSION}}` caret pins stay
  aligned. Generated by `pnpm release-doctor --fix-changeset`.

### Patch Changes

- Updated dependencies [6242b49]
- Updated dependencies [6242b49]
- Updated dependencies [ee234f5]
- Updated dependencies [8630d07]
- Updated dependencies [72bb45d]
  - @hogsend/engine@0.51.0
  - @hogsend/core@0.51.0
  - @hogsend/email@0.51.0
  - @hogsend/sms@0.51.0

## 0.50.0

### Minor Changes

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
- Updated dependencies [5cbec50]
- Updated dependencies [5cbec50]
- Updated dependencies [dc6a13d]
- Updated dependencies [0c1852c]
- Updated dependencies [0c1852c]
  - @hogsend/email@0.50.0
  - @hogsend/sms@0.50.0
  - @hogsend/core@0.50.0
  - @hogsend/engine@0.50.0
