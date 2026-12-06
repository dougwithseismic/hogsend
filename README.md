<p align="center">
  <img src="hogsend-logo.png" alt="Hogsend" width="120" />
</p>

# Hogsend

[![CI](https://github.com/dougwithseismic/hogsend/actions/workflows/ci.yml/badge.svg)](https://github.com/dougwithseismic/hogsend/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Discord](https://img.shields.io/badge/Discord-join%20the%20community-5865F2?logo=discord&logoColor=white)](https://discord.gg/rv6eZNvYrr)

## Your customer lifecycle belongs in your repo.

**Hogsend is a code-first lifecycle automation SDK and engine in TypeScript.** Author onboarding, trial conversion, payment recovery, dormancy win-back, and NPS rescue as typed TypeScript functions — **simulate weeks of behavior on a virtual clock in seconds**, review the timeline in a PR, and execute durably in production.

No drag-and-drop canvases. No YAML spaghetti. No per-contact pricing tax.

**[Interactive Studio Demo](https://hogsend.com/demo)** | **[Documentation](https://hogsend.com/docs)** | **[Growth Playbook](examples/growth-playbook/README.md)** | **[Architecture](docs/architecture-current.md)** | **[CLI Reference](https://hogsend.com/docs/cli)** | **[Compare](https://hogsend.com/docs/compare)**

> **Try the interactive Studio now** — [hogsend.com/demo](https://hogsend.com/demo) runs the real `@hogsend/studio` SPA directly in your browser against a seeded dataset ("Forgeline", an AI code-review SaaS) with contacts, sends, visual journey graphs, real-time buckets, and causal holdout lift — no login required.

---

## Try It in 15 Seconds (Zero Docker, Zero API Keys)

Simulate multi-week journeys on a virtual clock right from your terminal — no database, no Hatchet, no Redis, and no email keys required:

```bash
git clone https://github.com/dougwithseismic/hogsend.git
cd hogsend && pnpm install
pnpm simulate
```

Output from running five production journeys across weeks of simulated time:

```text
conversion-trial-upgrade · Trial — milestone user upgrades on day 5
1 email over 5 days; exits on subscription.created.

  +0m   Enrolled  on trial.started
  +0m   Sleep     usage-milestone for 3d → resumed at +3d
  +2d   Event     usage.milestone_reached {"sends":100}
  +3d   Email     conversion-usage-milestone → alex@startup.io · "You're on a roll — here's what Pro unlocks"
  +3d   Sleep     trial-midpoint for 4d → interrupted by exit at +5d
  +5d   Event     subscription.created {"plan":"pro"}
  +5d   Exited    subscription.created (exitOn)

feedback-nps · NPS — detractor clicks score 4 after reminder
2 emails over 18 days; completes.

  +0m   Enrolled        on user.created
  +0m   Sleep           day-14 for 14d → resumed at +14d
  +14d  Email           feedback-nps-survey → jordan@team.dev · "Quick question — how are we doing?"
  +14d  Wait for event  await-score: nps.submitted up to 3d → timed out at +17d
  +17d  Email           feedback-nps-survey → jordan@team.dev · "We'd still love your feedback (10 seconds)"
  +17d  Wait for event  await-score-reminder: nps.submitted up to 7d → event arrived at +18d
  +18d  Event           nps.submitted {"score":4}
  +18d  Checkpoint      scored-4
  +18d  Trigger         nps.detractor
  +18d  Completed
```

Run `pnpm simulate:md` to emit a Markdown table ready to paste into a pull request comment or CI check.

---

## What a Journey Looks Like

A `user.signed_up` event enrolls the contact, splits a deterministic A/B subject test, waits durably for `project.created` (up to 48 hours), respects recipient local business hours, and holds out 10% to measure true causal lift:

```typescript
import { days, defineJourney, hours, sendEmail } from "@hogsend/engine/journeys";

export const behavioralOnboarding = defineJourney({
  meta: {
    id: "behavioral-onboarding",
    name: "Play 1 — Behavioral Onboarding",
    enabled: true,
    trigger: { event: "user.signed_up" },
    entryLimit: "once",
    suppress: hours(12),
    exitOn: [{ event: "user.deleted" }],
    holdout: { percent: 10 },
    goal: "revenue",
  },

  run: async (user, ctx) => {
    const arm = await ctx.variant("welcome-subject", ["quickstart", "outcome"]);

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "activation-quickstart",
      subject:
        arm === "outcome"
          ? "Ship your first lifecycle journey in 10 minutes"
          : "Welcome — let's get your workspace set up",
    });

    const created = await ctx.waitForEvent({
      event: "project.created",
      timeout: days(2),
      label: "await-first-project",
    });

    if (created.timedOut) {
      const sendAt = await ctx.when.nextLocal(9, 30);
      await ctx.sleepUntil(sendAt, { label: "local-morning-nudge" });
      if (!(await ctx.guard.isSubscribed())) return;

      await sendEmail({
        to: user.email,
        userId: user.id,
        journeyStateId: user.stateId,
        journeyName: user.journeyName,
        template: "activation-nudge",
        subject: "Stuck on setup? Start from a working 1-command template",
      });
    }
  },
});
```

---

## The Growth Engineer's Playbook

Start from six clean, self-contained plays in [`examples/growth-playbook/`](examples/growth-playbook/README.md):

| Play | File | Primitives Demonstrated |
| :--- | :--- | :--- |
| **1. Behavioral Onboarding** | [behavioral-onboarding.ts](examples/growth-playbook/src/journeys/behavioral-onboarding.ts) | `holdout`, `ctx.variant`, `ctx.waitForEvent`, `ctx.when.nextLocal` + `ctx.sleepUntil` |
| **2. Trial-to-Paid Conversion** | [trial-conversion.ts](examples/growth-playbook/src/journeys/trial-conversion.ts) | `exitOn` mid-wait cancellation, `ctx.history.hasEvent`, `idempotencyLabel` |
| **3. Payment Recovery (Dunning)** | [payment-recovery.ts](examples/growth-playbook/src/journeys/payment-recovery.ts) | `once_per_period`, escalating reminders, instant exit on `payment.succeeded` |
| **4. Real-Time Dormancy Win-Back** | [dormancy-winback.ts](examples/growth-playbook/src/journeys/dormancy-winback.ts) | `bucketEntered("went-dormant")` real-time segment trigger, unsubscribe guard re-check |
| **5. 1-Click NPS & Detractor Rescue** | [nps-detractor-rescue.ts](examples/growth-playbook/src/journeys/nps-detractor-rescue.ts) | Semantic email clicks with 30s scanner-burst protection, `lookback`, cross-journey `ctx.trigger` |
| **6. Power-User Expansion & Referral** | [expansion-referral.ts](examples/growth-playbook/src/journeys/expansion-referral.ts) | Cross-channel orchestration (`sendFeedItem` in-app + `sendEmail`) |

---

## Engineering Highlights

Hogsend isn't a thin Resend wrapper — it solves the hard reliability and measurement problems teams usually spend months rebuilding:

- **Two-layer replay-safe idempotency:** Durable journeys replay from the top on worker crashes or redeploys. Every `sendEmail()`, `sendSms()`, and `ctx.trigger()` is automatically keyed by `(hatchetRunId, nearestWaitLabel, discriminant)` and deduplicated via both durable memoization and Postgres unique indexes.
- **Virtual-clock testing & CI simulation (`@hogsend/testing`):** Deterministic unit tests and `hogsend simulate` run the exact journey code against virtual time, scripted events, guard changes, and Vitest matchers (`toHaveSent`, `toHaveSentTimes`) — zero Docker or network calls.
- **Causal incrementality & 8-model attribution (`@hogsend/attribution`):** Deterministic per-journey and global holdout cohorts compute real incremental lift and win probability alongside 8 pure, I/O-free attribution models (`first`, `last`, `lastNonDirect`, `linear`, `timeDecay`, `positionU`, `positionW`, `blended`).
- **Real-time Buckets (`defineBucket()`):** Code-defined behavioral segments that recompute as events arrive (complementing 24h batch cohorts) and emit `bucket.entered` / `bucket.left` events to trigger journeys directly.
- **Deferred scanner-burst filtering for 1-click email actions:** Enterprise scanners (SafeLinks, Proofpoint) pre-click every link in an email within seconds. Hogsend defers semantic click confirmation across a 30-second burst window so real human NPS/survey clicks win and scanner bursts are dropped.
- **Provider-neutral "dumb wire" architecture:** `EmailProvider` (Resend, Postmark), `SmsProvider` (Twilio), and `AnalyticsProvider` (PostHog — optional) own only transport and webhook normalization. The engine owns React Email rendering, preferences, frequency caps, RFC 8058 one-click unsubscribe, and first-party link/open tracking.
- **Agent-native workflows with human review:** Coding agents can prototype JSON Journey Blueprints over MCP (`@hogsend/mcp`) and promote proven ones into committed TypeScript via `hogsend blueprints promote`.

---

## How It Works

Events arrive from your product (`@hogsend/js`, `@hogsend/react`, `@hogsend/client`), signed webhooks (Stripe, Clerk, Supabase, Segment), or PostHog. Durable journeys react across email, in-app, SMS, Discord, and Telegram, then feed opens, clicks, and lifecycle outcomes back onto the same contact spine.

<p align="center">
  <img src="hogsend-lifecycle.png" alt="Hogsend lifecycle architecture" width="100%" />
</p>

> Deep dive: **[Architecture](docs/architecture-current.md)** | **[How It Works](https://hogsend.com/docs/concepts/how-it-works)** | **[Buckets](https://hogsend.com/docs/guides/buckets)** | **[Why Hatchet?](https://hogsend.com/docs/concepts/why-hatchet)**

---

## Studio & Example Emails

Hogsend ships with **Studio** (`@hogsend/studio`), an observe-and-operate admin SPA served at `/studio` on your API (or live in your browser at **[hogsend.com/demo](https://hogsend.com/demo)**). Authoring stays in git; Studio gives you live journey graphs, causal lift readouts, per-send delivery timelines, template previews, and operational controls.

<table>
  <tr>
    <td width="50%" valign="top"><b>Sends</b><br/><sub>Filter, sort, and drill into every delivery + engagement timeline</sub><br/><img src="apps/docs/public/images/studio/studio-sends.png" alt="Hogsend Studio — email send log" width="100%"/></td>
    <td width="50%" valign="top"><b>Journeys</b><br/><sub>Completion funnels, live node counts, and enable/disable toggles</sub><br/><img src="apps/docs/public/images/studio/studio-journeys.png" alt="Hogsend Studio — journeys view" width="100%"/></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>Templates</b><br/><sub>React Email catalog with live HTML previews and send-test</sub><br/><img src="apps/docs/public/images/studio/studio-templates.png" alt="Hogsend Studio — templates view" width="100%"/></td>
    <td width="50%" valign="top"><b>Overview</b><br/><sub>Delivery, bounce, and engagement health across the instance</sub><br/><img src="apps/docs/public/images/studio/studio-overview.png" alt="Hogsend Studio — overview dashboard" width="100%"/></td>
  </tr>
</table>

<details>
<summary><b>Preview all 13 bundled React Email lifecycle templates</b></summary>

<table>
  <tr>
    <td width="33%" valign="top"><b>Setup guide</b><br/><sub><code>activation-quickstart</code></sub><br/><img src="apps/docs/public/images/emails/activation-quickstart.png" alt="Setup guide email" width="100%"/></td>
    <td width="33%" valign="top"><b>No events yet</b><br/><sub><code>activation-nudge</code></sub><br/><img src="apps/docs/public/images/emails/activation-nudge.png" alt="Activation nudge email" width="100%"/></td>
    <td width="33%" valign="top"><b>Journeys as code</b><br/><sub><code>activation-feature-highlight</code></sub><br/><img src="apps/docs/public/images/emails/activation-feature-highlight.png" alt="Feature highlight email" width="100%"/></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>What others build</b><br/><sub><code>activation-community</code></sub><br/><img src="apps/docs/public/images/emails/activation-community.png" alt="Community email" width="100%"/></td>
    <td width="33%" valign="top"><b>Usage milestone</b><br/><sub><code>conversion-usage-milestone</code></sub><br/><img src="apps/docs/public/images/emails/conversion-usage-milestone.png" alt="Usage milestone email" width="100%"/></td>
    <td width="33%" valign="top"><b>Trial ending</b><br/><sub><code>conversion-trial-expiring</code></sub><br/><img src="apps/docs/public/images/emails/conversion-trial-expiring.png" alt="Trial expiring email" width="100%"/></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>Win-back offer</b><br/><sub><code>conversion-winback-offer</code></sub><br/><img src="apps/docs/public/images/emails/conversion-winback-offer.png" alt="Win-back offer email" width="100%"/></td>
    <td width="33%" valign="top"><b>Milestone unlocked</b><br/><sub><code>retention-achievement</code></sub><br/><img src="apps/docs/public/images/emails/retention-achievement.png" alt="Achievement email" width="100%"/></td>
    <td width="33%" valign="top"><b>Weekly digest</b><br/><sub><code>retention-weekly-digest</code></sub><br/><img src="apps/docs/public/images/emails/retention-weekly-digest.png" alt="Weekly digest email" width="100%"/></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>Dormancy check-in</b><br/><sub><code>reactivation-checkin</code></sub><br/><img src="apps/docs/public/images/emails/reactivation-checkin.png" alt="Reactivation check-in email" width="100%"/></td>
    <td width="33%" valign="top"><b>Final nudge</b><br/><sub><code>reactivation-final-nudge</code></sub><br/><img src="apps/docs/public/images/emails/reactivation-final-nudge.png" alt="Final nudge email" width="100%"/></td>
    <td width="33%" valign="top"><b>NPS survey</b><br/><sub><code>feedback-nps-survey</code></sub><br/><img src="apps/docs/public/images/emails/feedback-nps-survey.png" alt="NPS survey email" width="100%"/></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><b>Payment failed</b><br/><sub><code>churn-payment-failed</code></sub><br/><img src="apps/docs/public/images/emails/churn-payment-failed.png" alt="Payment failed email" width="100%"/></td>
    <td width="33%"></td>
    <td width="33%"></td>
  </tr>
</table>

</details>

---

## Scaffold & Run Your Own App

Hogsend is consumed as a versioned npm framework (`@hogsend/engine`) — never a fork. Scaffold a thin consumer app that holds only your journeys, buckets, templates, and webhook sources:

```bash
pnpm create hogsend@latest my-app --domain mysite.com
cd my-app
pnpm bootstrap          # Docker, .env, Hatchet token, migrations
pnpm hogsend dev        # API + worker + Studio at localhost:3002/studio
```

Upgrade the framework anytime with `pnpm up "@hogsend/*"`.

### Low-Cost, Serverless & Scaled Deployment

- **Vercel ($0/mo) & Cloudflare Workers ($0–$5/mo):** The client/React SDKs (`@hogsend/js`, `@hogsend/react`, `@hogsend/client`) are 100% `fetch`-based for Edge/Workers, and the docs + zero-backend Studio demo (`apps/docs`) deploy directly to **Vercel Hobby ($0/mo)** or **Cloudflare Workers (`@opennextjs/cloudflare`) / Pages**. See the **[Vercel, Cloudflare & Low-Cost Hosting guide](https://hogsend.com/docs/operating/deploy-serverless)**.
- **Compact single-process engine (1 container, no Redis):** Set `HOGSEND_EMBEDDED_WORKER=true` to run the HTTP API and Hatchet worker inside one Node process, and omit `REDIS_URL` to use the built-in bounded in-memory cache/throttle fallback — ideal for a single ~$5/mo container paired with Hatchet Cloud and Neon/Supabase Postgres.
- **Scaled deployment:** Split `api` and `worker` independently with PostgreSQL/TimescaleDB, Redis, and Hatchet (self-hosted or Hatchet Cloud).

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/hogsend-posthog-audience-stack?referralCode=dougie)

> Guides: **[Getting Started](https://hogsend.com/docs/getting-started)** | **[Vercel, Cloudflare & Low-Cost](https://hogsend.com/docs/operating/deploy-serverless)** | **[Deploy with Docker](https://hogsend.com/docs/operating/deploy-docker)** | **[CLI Reference](https://hogsend.com/docs/cli)**

---

## Stack & Packages

| Layer | Packages / Tools |
| :--- | :--- |
| **Core Engine** | `@hogsend/engine`, `@hogsend/core`, `@hogsend/db` (Hono, Drizzle ORM, PostgreSQL) |
| **Durable Execution** | Hatchet (`ctx.sleep`, `ctx.waitForEvent`, replay-safe tasks) |
| **Email & SMS** | `@hogsend/email` (React Email), `@hogsend/sms`, `@hogsend/plugin-resend`, `@hogsend/plugin-postmark`, `@hogsend/plugin-twilio` |
| **SDKs & UI** | `@hogsend/js`, `@hogsend/react`, `@hogsend/client`, `@hogsend/studio` |
| **Testing, CLI & AI** | `@hogsend/testing`, `@hogsend/cli` (`hogsend`), `create-hogsend`, `@hogsend/mcp` |
| **Growth & Attribution** | `@hogsend/attribution`, `@hogsend/plugin-posthog`, `@hogsend/plugin-discord`, `@hogsend/plugin-telegram`, `@hogsend/plugin-meta-capi`, `@hogsend/plugin-apollo` |

---

## Contributing & License

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, Biome style rules, and testing instructions.

Licensed under the [MIT License](LICENSE). Built by [Doug Silkstone](https://www.linkedin.com/in/dougsilkstone/).
