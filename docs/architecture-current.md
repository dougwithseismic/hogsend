# Architecture — Current State

Last updated: 2026-12-06

How Hogsend's packages, runtime pipeline, testing simulator, and Studio fit together.

---

## High-Level System Architecture

```mermaid
flowchart LR
  subgraph Sources["Event Sources"]
    JS["@hogsend/js + @hogsend/react"]
    SDK["@hogsend/client / POST /v1/events"]
    WH["Signed Webhooks\n(Stripe, Clerk, Supabase, Segment, PostHog, custom)"]
  end

  subgraph Engine["@hogsend/engine (Hono HTTP API)"]
    Ingest["Ingestion Pipeline\n1. Persist user_events\n2. Route to durable tasks\n3. Evaluate exitOn rules\n4. Recompute Buckets\n5. Identity-gated contact resolve"]
    Admin["/v1/admin/* API\nMetrics, Journeys, Contacts,\nSends, Blueprints, Lift"]
    Track["First-Party Tracking\n/v1/t/c/:id (clicks)\n/v1/t/o/:id (opens)\n/s/:code (SMS links)"]
    Studio["@hogsend/studio SPA\nServed at /studio\n(or static demo at /demo)"]
  end

  subgraph Durable["Durable Execution (Hatchet Worker)"]
    Journeys["defineJourney() Tasks\nctx.sleep / ctx.sleepUntil / ctx.when\nctx.waitForEvent / ctx.variant / ctx.once\n2-Layer Replay Idempotency"]
    Blueprints["Journey Blueprint Interpreter\nJSON graphs -> promote to TS"]
    BgJobs["Built-in Workflows\nCampaigns, Bucket Reconcile,\nSemantic Click Burst Confirm,\nAlerts, Outbound Webhooks"]
  end

  subgraph Channels["Provider-Neutral Channels"]
    Email["Tracked Mailer\nReact Email -> Prefs/Caps/Holdout\n-> Link Rewrite -> Resend / Postmark"]
    SMS["Tracked SMS\nTCPA Opt-in -> Short Links -> Twilio"]
    InApp["In-App Feed / Banners / Toasts\nDiscord / Telegram / Outbound Webhooks"]
  end

  subgraph Storage["Data Layer"]
    PG[("PostgreSQL / TimescaleDB\n(Drizzle ORM)")]
    Redis[("Redis (Optional)\nIn-memory fallback when unset")]
  end

  Sources --> Ingest
  Ingest --> PG
  Ingest --> Durable
  Durable --> Channels
  Channels --> Track
  Track --> Ingest
  Studio --> Admin
  Admin --> PG
  Engine --> Redis
```

---

## Core Design Principles

1. **Consumed as a versioned dependency, not a fork.** The framework lives in `@hogsend/engine`, `@hogsend/core`, `@hogsend/db`, `@hogsend/email`, `@hogsend/sms`, and provider plugins. Consumer apps (scaffolded via `pnpm create hogsend@latest`) hold only their journeys, buckets, email/SMS templates, and webhook sources.
2. **Zero-infrastructure simulation (`@hogsend/testing` + `hogsend simulate`).** Journeys import from `@hogsend/engine/journeys` (environment-free), allowing deterministic virtual-clock simulation of multi-week journeys in milliseconds with no Docker, Postgres, Redis, or Hatchet.
3. **Two-layer replay safety.** Durable journeys replay from top on worker restart. Every `sendEmail()`, `sendSms()`, and `ctx.trigger()` is auto-keyed by `(hatchetRunId, nearestWaitOrCheckpointLabel, discriminant)` and deduplicated via both durable memoization and Postgres unique indexes.
4. **Provider-neutral "dumb wire" contracts.** `EmailProvider`, `SmsProvider`, and `AnalyticsProvider` own only transport and webhook normalization. The engine owns React Email rendering, preferences, frequency caps, global control holdouts, RFC 8058 one-click unsubscribe, and first-party click/open tracking.
5. **Identity-gated contact resolution.** Anonymous traffic is recorded in `user_events` without minting ghost CRM rows. Once identity is asserted, `adoptOrphanHistory()` links prior anonymous events, journey states, and sends to the canonical contact.
6. **Observe-only Studio + Code-first authoring.** Studio (`/studio`) inspects contacts, sends, funnels, buckets, journeys, campaigns, referrals, and causal lift readouts — while authoring stays in git-reviewed TypeScript (with JSON Journey Blueprints as an agent prototyping path promoted via `hogsend blueprints promote`).

---

## Workspace Map

| Area | Packages / Apps | Role |
| :--- | :--- | :--- |
| **Core Engine** | `@hogsend/core`, `@hogsend/db`, `@hogsend/engine` | Types, condition engine, Drizzle schema/migrations, Hono API + Hatchet worker factories |
| **Messaging** | `@hogsend/email`, `@hogsend/sms`, `@hogsend/plugin-resend`, `@hogsend/plugin-postmark`, `@hogsend/plugin-twilio` | React Email/SMS rendering and swappable transport plugins |
| **SDKs & UI** | `@hogsend/js`, `@hogsend/react`, `@hogsend/client`, `@hogsend/studio` | Browser event/feed/flag/referral SDK, React hooks & components, typed server SDK, admin SPA |
| **Testing & DX** | `@hogsend/testing`, `@hogsend/cli` (`hogsend`), `create-hogsend`, `@hogsend/mcp` | Virtual-clock simulator & Vitest matchers, CLI, app scaffolder, MCP server for coding agents |
| **Growth & Integrations** | `@hogsend/attribution`, `@hogsend/plugin-posthog`, `@hogsend/plugin-discord`, `@hogsend/plugin-telegram`, `@hogsend/plugin-apollo`, `@hogsend/plugin-meta-capi` | 8-model pure revenue attribution, PostHog sync, community & ad connectors |
| **Apps & Examples** | `apps/api`, `apps/docs`, `examples/my-first-hogsend`, `examples/growth-playbook` | Dogfood app, documentation & static Studio demo (`hogsend.com`), runnable examples |

---

## Deployment Topologies

- **Zero-infra simulation (local / CI):** `hogsend simulate` runs directly on Node 22 — no containers or secrets required.
- **Compact self-host (small teams):** Single Node process (`HOGSEND_EMBEDDED_WORKER=true`, running API + Worker together) + Postgres + Hatchet (no Redis required; falls back to bounded in-memory cache/throttle).
- **Scaled self-host:** Independent `api` and `worker` services + PostgreSQL/TimescaleDB + Redis + Hatchet (or Hatchet Cloud).
