# Hogsend Growth Engineer's Playbook

Six production-grade lifecycle journeys written in plain TypeScript — zero Docker, zero database, and zero API keys required to simulate locally.

## Try it in 10 seconds

From the Hogsend monorepo root:

```bash
pnpm simulate
```

Or render a PR-ready Markdown table of every scenario:

```bash
pnpm simulate:md
```

Standalone (outside this monorepo):

```bash
pnpm install
pnpm simulate
```

## What's inside

| # | Play | Primitives demonstrated |
| :--- | :--- | :--- |
| 1 | [behavioral-onboarding.ts](src/journeys/behavioral-onboarding.ts) | `holdout`, `ctx.variant`, `ctx.waitForEvent`, `ctx.when.nextLocal` + `ctx.sleepUntil`, `ctx.guard.isSubscribed` |
| 2 | [trial-conversion.ts](src/journeys/trial-conversion.ts) | `exitOn` mid-wait cancellation, `ctx.history.hasEvent`, `idempotencyLabel`, `holdout` |
| 3 | [payment-recovery.ts](src/journeys/payment-recovery.ts) | `once_per_period`, escalating dunning, instant exit on `payment.succeeded` |
| 4 | [dormancy-winback.ts](src/journeys/dormancy-winback.ts) | `bucketEntered("went-dormant")` real-time segment trigger, unsubscribe guard re-check |
| 5 | [nps-detractor-rescue.ts](src/journeys/nps-detractor-rescue.ts) | 1-click semantic email answers, reminder with `lookback` gap protection, cross-journey `ctx.trigger` |
| 6 | [expansion-referral.ts](src/journeys/expansion-referral.ts) | Cross-channel orchestration (`sendFeedItem` in-app + `sendEmail` follow-up) |

Real-time behavioral segments live in [src/buckets.ts](src/buckets.ts), and deterministic scenarios live in [scenarios/](scenarios/).
