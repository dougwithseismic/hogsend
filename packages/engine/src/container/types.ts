import type { HatchetClient } from "@hatchet-dev/typescript-sdk/v1/index.js";
import type {
  AccountLinkHooks,
  AccountLinkProvider,
  AnalyticsEventMirrorConfig,
  AnalyticsProvider,
  ConversionDestination,
  CrmProvider,
  CrmStageMap,
  DefinedConversion,
  DefinedFlag,
  DefinedFunnel,
  DefinedReferral,
  EmailProvider,
  EnrichmentProvider,
  FunnelStageEntry,
  FxRateProvider,
  JourneySourceLocation,
  PostHogService,
  SmsProvider,
  TimeZone,
} from "@hogsend/core";
import type { BucketRegistry, JourneyRegistry } from "@hogsend/core/registry";
import type { SendWindow } from "@hogsend/core/schedule";
import type { Database, DatabaseClient, JournalShape } from "@hogsend/db";
import type { TemplateRegistry } from "@hogsend/email";
import type { SmsTemplateRegistry } from "@hogsend/sms";
import type { DefinedBucket } from "../buckets/define-bucket.js";
import type { DefinedCampaign } from "../campaigns/define-campaign.js";
import type { ConnectorActionRegistry } from "../connectors/action-registry-singleton.js";
import type { DefinedConnectorAction } from "../connectors/define-action.js";
import type { DefinedConnector } from "../connectors/define-connector.js";
import type { ConnectorRegistry } from "../connectors/registry-singleton.js";
import type { DefinedDestination } from "../destinations/define-destination.js";
import type { env } from "../env.js";
import type { DefinedJourney } from "../journeys/define-journey.js";
import type { AccountLinkProviderRegistry } from "../lib/account-link-provider-registry.js";
import type { AnalyticsProviderRegistry } from "../lib/analytics-provider-registry.js";
import type { Auth } from "../lib/auth.js";
import type { CrmProviderRegistry } from "../lib/crm-provider-registry.js";
import type { DomainStatusService } from "../lib/domain-status.js";
import type { EmailProviderRegistry } from "../lib/email-provider-registry.js";
import type {
  EmailService,
  FrequencyCapConfig,
} from "../lib/email-service-types.js";
import type { EnrichmentProviderRegistry } from "../lib/enrichment-provider-registry.js";
import type { FlagRegistry } from "../lib/flags-registry.js";
import type { FunnelRegistry } from "../lib/funnel-registry.js";
import type { FxLens } from "../lib/fx.js";
import type { IdentityService } from "../lib/identity-service.js";
import type { Logger } from "../lib/logger.js";
import type { ReferralRegistry } from "../lib/referral-registry.js";
import type { SmsProviderRegistry } from "../lib/sms-provider-registry.js";
import type { SmsService } from "../lib/sms-service-types.js";
import type { DefinedList } from "../lists/define-list.js";
import type { ListRegistry } from "../lists/registry.js";
import type { DefinedContactSource } from "../sources/define-contact-source.js";
import type { ContactSourceRegistry } from "../sources/registry.js";
import type { DefinedWebhookSource } from "../webhook-sources/define-webhook-source.js";

export interface HogsendDefaults {
  /** Global fallback IANA timezone for scheduling. Defaults to "UTC". */
  timezone: TimeZone;
  /** Default quiet-hours / send window auto-applied by `ctx.when`. */
  sendWindow?: SendWindow;
  /** Optional per-recipient frequency cap enforced in the mailer. */
  frequencyCap?: FrequencyCapConfig;
}

export interface HogsendClient {
  env: typeof env;
  logger: Logger;
  db: Database;
  dbClient: DatabaseClient;
  auth: Auth;
  emailService: EmailService;
  /**
   * The container-held registry of email providers, keyed by `meta.id`. The
   * `POST /v1/webhooks/email/:providerId` route resolves the verifying provider
   * out of this. Holds at least the resolved active provider.
   */
  emailProviders: EmailProviderRegistry;
  /**
   * The single resolved active email provider (the one the mailer sends
   * through). Resolved from `opts.email.defaultProvider` / `EMAIL_PROVIDER`,
   * defaulting to the env-built Resend provider for byte-for-byte parity.
   */
  emailProvider: EmailProvider;
  /**
   * Cached sending-domain status for the ACTIVE provider. Consumed by the
   * mailer's test-mode check (F3 — sync `testModeCached()` per send), the
   * `GET/POST /v1/admin/domain` routes, and (via HTTP) the CLI
   * (`hogsend domain`) + Studio Setup view. In-memory cache only; the per-send
   * path never awaits a provider call.
   */
  domainStatus: DomainStatusService;
  /**
   * The app's template registry (key → component + subject + category +
   * optional preview/examples). Same object threaded into the engine mailer;
   * exposed here so admin preview/catalog routes can enumerate keys and render
   * templates without going through a send. Empty when no templates are wired.
   */
  templates: TemplateRegistry;
  /**
   * The engine-owned tracked SMS sender (the SMS sibling of {@link emailService}).
   * When no SMS provider is configured this is an inert stub whose `send` throws
   * an actionable error — so an existing deploy without Twilio creds boots clean.
   */
  smsService: SmsService;
  /**
   * The container-held registry of SMS providers, keyed by `meta.id`. The
   * `POST /v1/webhooks/sms/:providerId` route resolves the verifying provider
   * out of this. Empty when no SMS provider is configured.
   */
  smsProviders: SmsProviderRegistry;
  /**
   * The single resolved active SMS provider the tracked sender delivers through.
   * Undefined when no SMS provider is configured.
   */
  smsProvider?: SmsProvider;
  /**
   * The container-held registry of account-link providers (Steam, Twitch, or
   * consumer-authored via `defineAccountLink`), keyed by `meta.id`. The
   * `/v1/accounts/:provider/*` routes resolve providers out of this and 404 an
   * unknown id. Unlike email/SMS/analytics there is NO single active provider:
   * the player picks one per link, so there is no `accountLinkProvider` field,
   * no `ACCOUNT_LINK_PROVIDER` env, and no "not registered" boot throw — the
   * missing symmetry is deliberate. Empty when none configured (an
   * unconfigured provider is ABSENT, never present-but-disabled).
   */
  accountLinkProviders: AccountLinkProviderRegistry;
  /**
   * The consumer's account-link hooks, held VERBATIM — no wrapping, no
   * per-hook defaulting. The container only holds them: `beforeLink` is
   * invoked by the hosted callback (PRD 07) and `afterLink`/`afterUnlink` by
   * the link store (PRD 03), and by nothing else (DECISIONS §15.4). `{}` when
   * none supplied.
   */
  accountLinkHooks: AccountLinkHooks;
  /** Parsed + validated ACCOUNT_LINK_ALLOWED_ORIGINS. Empty array = none permitted. */
  accountLinkAllowedOrigins: string[];
  /**
   * The container-held registry of referral definitions (`defineReferral`),
   * keyed by id. There is NO env preset and NO single active referral: a
   * referral exists because it was authored in code, and a product may run
   * several at once. EMPTY is the normal state of a deploy that never asked
   * for referrals, and every wired site (the arrive touch, the bind at
   * identity adoption, the qualify evaluation in `ingestEvent`, the conversion
   * tree walk) is INERT while it stays empty.
   */
  referrals: ReferralRegistry;
  /**
   * The container-held registry of enrichment providers, keyed by `meta.id` —
   * the enrichment sibling of {@link smsProviders}. Empty when no enrichment
   * provider is configured.
   */
  enrichmentProviders: EnrichmentProviderRegistry;
  /**
   * The single resolved active enrichment provider `refineContact()` looks up
   * through. Undefined when no enrichment provider is configured — a deploy
   * with no enrichment is a valid deploy (refinement stays inert).
   */
  enrichmentProvider?: EnrichmentProvider;
  /**
   * The container-held registry of CRM providers, keyed by `meta.id`. The
   * `POST /v1/webhooks/crm/:providerId` route resolves the verifying provider
   * out of this and the reconciliation poll walks it. Unlike email/SMS there
   * is no single "active" CRM — many sync concurrently; `pushLead` callers
   * name the provider. Empty when none configured.
   */
  crmProviders: CrmProviderRegistry;
  /**
   * The funnel registry (§5b.4): every `defineFunnel` plus the synthesized
   * `"default"` carrying the crm sugar. Routes stage events by
   * (provider, pipeline) claim; admin stats/Studio render per funnel.
   */
  funnels: FunnelRegistry;
  /**
   * The registry of code-defined feature flags (`defineFlag`), keyed by
   * `meta.key`. Built from `opts.flags`; the boot reconciler + Studio read it.
   * Empty when no flags are defined in code (DB/Studio flags still evaluate).
   */
  flagRegistry: FlagRegistry;
  /**
   * The container-held registry of analytics providers, keyed by `meta.id` —
   * the analytics sibling of {@link emailProviders}. Built from env presets
   * (`analyticsProvidersFromEnv`) merged consumer-last.
   */
  analyticsProviders: AnalyticsProviderRegistry;
  /**
   * The single resolved ACTIVE analytics provider (identity PULL + person
   * writes + capture). Undefined when nothing is configured — every consumer
   * treats that as a silent no-op.
   */
  analytics?: AnalyticsProvider;
  /**
   * Identity-attach helper that resolves/merges a contact AND propagates the
   * analytics merge (§5.3) in one call, for identity-attach OUTSIDE the
   * `/v1/events` ingest path. Discord `/link` (§7) wires its `resolveContact`
   * callback to `client.identity.linkContact` so a successful contact-merge
   * folds the discord-keyed person into the canonical one through the SAME
   * engine emission ingest uses — never bespoke per-consumer plumbing.
   */
  identity: IdentityService;
  /**
   * The OPTIONAL base-currency FX lens (docs/groups.md §Base-currency lens):
   * `getBaseCurrency()` resolves the effective reporting currency PER CALL
   * (code pin → Studio operator setting → env `BASE_CURRENCY`; null = lens
   * off) and `getRatesToBase()` is the fail-soft quote→base sheet the admin
   * group revenue views convert through. The per-currency revenue LAW is
   * untouched; this only serves an opt-in converted view on top of it.
   */
  fx: FxLens;
  registry: JourneyRegistry;
  /**
   * Map of enabled journey id → its captured `run` source string. Populated by
   * `buildJourneyRegistry` (skips journeys whose source failed to serialize).
   * Consumed by the Studio journey-graph route, which parses the source lazily
   * with acorn to derive a visual workflow. Empty when no journeys are wired.
   */
  journeySources: Map<string, string>;
  /**
   * The consumer's `Templates`/`Events` `as const` maps, normalized to always
   * be present (`{ templates: {}, events: {} }` when unwired). Consumed by the
   * Studio journey-graph route to resolve `Templates.X` / `Events.X` member
   * expressions to their real values, for exact previews + stable node ids.
   */
  journeyConstants: {
    templates: Record<string, string>;
    events: Record<string, string>;
  };
  /**
   * Map of enabled journey id → its `defineJourney` call-site `{ path, line }`.
   * Populated by `buildJourneyRegistry`. Consumed by the Studio journey-graph
   * route to build an "open in editor" deep link. Absent ids had no capturable
   * call-site (e.g. bucket-generated reaction journeys).
   */
  journeySourceLocations: Map<string, JourneySourceLocation>;
  /**
   * The bucket registry (id map + event/property inverted indexes for candidate
   * narrowing). Built and installed as the process singleton at client build;
   * the real-time ingest path reads it via `getBucketRegistrySingleton()`.
   * Empty when no buckets are wired.
   */
  bucketRegistry: BucketRegistry;
  /**
   * The email-list registry (D3): code-defined subscription categories layered
   * on `email_preferences.categories`, with the LOCKED polarity rule that is the
   * single source of truth for the mailer's suppression check AND the preference
   * center. Built and installed as the process singleton at client build (read
   * elsewhere via `getListRegistry()`). Empty when no lists are wired.
   */
  listRegistry: ListRegistry;
  /**
   * Code-defined one-shot campaigns (broadcasts), verbatim from
   * `opts.campaigns`. The worker's boot reconciler turns them into scheduled
   * `campaigns` rows; empty when none are wired.
   */
  campaigns: DefinedCampaign[];
  /**
   * The unified inbound CONNECTOR registry, keyed by `meta.id`. Holds every
   * transport: webhook (the `:sourceId` dispatch + legacy webhookSources),
   * gateway, and poll. Installed as the process singleton in BOTH the API and
   * worker. The webhook route reads `getByTransport("webhook")`; the generic
   * `/v1/connectors/:id/*` routes read `get(id).handlers`.
   */
  connectorRegistry: ConnectorRegistry;
  /**
   * The contact-source registry (Clay/Attio/generic-webhook origins), keyed by
   * `meta.id`. `isProspectSource()` classifies a contact's `contacts.source` as
   * a cold prospect origin; the cold posture + write-back travel with each
   * entry. Installed as the process singleton in BOTH the API and worker.
   */
  contactSourceRegistry: ContactSourceRegistry;
  /**
   * The connector OUTBOUND ACTION registry, keyed by `${connectorId}:${name}`.
   * Holds the journey-callable imperative actions (Discord post / broadcast /
   * mention / DM) the standalone `sendConnectorAction()` resolves. Socket-free —
   * independent of any inbound gateway runtime. Empty when none are wired.
   */
  connectorActionRegistry: ConnectorActionRegistry;
  hatchet: HatchetClient;
  /**
   * The client repo's migration journal (`migrations/meta/_journal.json`),
   * powering the `schema.client` block of `GET /v1/health`. Defaults to an
   * empty journal — a client that injects none has a trivially-in-sync client
   * track. The CLIENT track never gates boot (client-owned); engine does.
   */
  clientJournal: JournalShape;
  /**
   * Resolved scheduling + frequency-cap defaults. `timezone` always has a value
   * ("UTC" when unset). Read by the journey context (tz/window) and the mailer
   * (frequency cap).
   */
  defaults: HogsendDefaults;
  /**
   * Resolved browser-readable contact projection (`GET /v1/contacts/me`).
   * `publicProperties` is an operator ALLOWLIST of exact `contacts.properties`
   * keys; `exposeEmail` opts the address in. Both default to closed
   * (`[]` / `false`), so a deploy that configures nothing exposes nothing.
   */
  contactsConfig: { publicProperties: string[]; exposeEmail: boolean };
}

export interface HogsendClientOptions {
  /** Journeys to register in the {@link JourneyRegistry}. Defaults to none. */
  journeys?: DefinedJourney[];
  /**
   * The consumer's `Templates`/`Events` `as const` maps (each a
   * `CONST_NAME -> "value"` record). Threaded into the Studio journey-graph
   * route so `Templates.X` / `Events.X` member expressions in a journey's `run`
   * source resolve to their real runtime values — yielding exact email-template
   * previews and stable, join-safe `wait-event:${value}` / `digest:${value}`
   * node ids (instead of positional `unstable` synthetics). Defaults to none.
   */
  journeyConstants?: {
    templates?: Record<string, string>;
    events?: Record<string, string>;
  };
  /** Buckets to register in the {@link BucketRegistry}. Defaults to none. */
  buckets?: DefinedBucket[];
  /**
   * Email lists (D3) to register in the {@link ListRegistry}. Each is a
   * `defineList()` subscription category (id + name + `defaultOptIn`). The
   * registry drives the mailer's list-aware suppression check and the
   * preference center. Defaults to none (empty registry ⇒ legacy opt-in).
   */
  lists?: DefinedList[];
  /**
   * Code-defined one-shot campaigns (broadcasts) — `defineCampaign()` files.
   * Carried on the client so the worker's boot reconciler can schedule them
   * (see `reconcileDefinedCampaigns`); the API process only stores them.
   * Defaults to none.
   */
  campaigns?: DefinedCampaign[];
  /**
   * Email is a first-class channel. Its config is grouped here rather than
   * spread across top-level args — the engine owns the cohesive email pipeline
   * (templates → render → preference checks → tracking → `email_sends` write),
   * and the {@link EmailProvider} is only the swappable wire under it.
   *
   * - `provider` — a single swappable email provider (Resend, Postmark, SES…),
   *   the back-compat one-provider seam. MERGED LAST (after env presets and
   *   `providers`), so it wins on id collision. Tracking/rendering/preferences
   *   come along for free regardless of which provider you supply.
   * - `providers` — register MANY providers into the {@link EmailProviderRegistry}
   *   (e.g. Resend + Postmark) so the `POST /v1/webhooks/email/:providerId`
   *   route can verify each one's webhooks. Merged AFTER the env presets and
   *   BEFORE `provider`.
   * - `defaultProvider` — the active provider id the mailer sends through.
   *   Resolves as `defaultProvider ?? EMAIL_PROVIDER ?? "resend"`. If it names a
   *   provider that isn't registered, the container throws at boot with the list
   *   of registered ids.
   * - `templates` — the app's template registry (key → component + subject +
   *   category), threaded into the engine mailer and onward to
   *   `getTemplate(..., { registry })`. The engine bakes in no business
   *   templates; clients own their `.tsx` files + registry. Defaults to an
   *   empty registry (no sendable template keys).
   *
   * Other channels (SMS, push, Slack) are NOT configured here — they're plain
   * functions a journey imports and calls.
   */
  email?: {
    provider?: EmailProvider;
    providers?: EmailProvider[];
    defaultProvider?: string;
    templates?: TemplateRegistry;
  };
  /**
   * SMS is a first-class channel (the SMS sibling of {@link email}). Its config
   * is grouped here; the engine owns the cohesive SMS pipeline (templates →
   * render → preference/suppression checks → `sms_sends` write → STOP handling),
   * and the {@link SmsProvider} (Twilio, …) is only the swappable wire.
   *
   * - `provider` — a single SMS provider. Merged LAST (after env presets and
   *   `providers`), so it wins on id collision.
   * - `providers` — register MANY providers into the {@link SmsProviderRegistry}
   *   so `POST /v1/webhooks/sms/:providerId` can verify each one's webhooks.
   * - `defaultProvider` — the active provider id the tracked sender delivers
   *   through. Resolves as `defaultProvider ?? SMS_PROVIDER ?? "twilio"`. If it
   *   names an unregistered provider, the container throws at boot.
   * - `templates` — the app's SMS template registry (key → component +
   *   category), threaded into the tracked SMS sender.
   * - `from` — the E.164 default sender (overrides env `SMS_FROM`).
   * - `stopFooter` — the compliance footer appended to non-transactional
   *   bodies; `false` disables it, a string overrides the default text.
   * - `optOutReplies` — send STOP/START/HELP confirmation replies (default off;
   *   the carrier already replies and a post-STOP send is blocked).
   * - `linkTracking` — rewrite bare URLs in rendered bodies to first-party
   *   short tracked links (`/s/:code`). Default true (overrides env
   *   `SMS_LINK_TRACKING`).
   * - `linkHost` — the full origin short links are minted under (overrides
   *   env `SMS_LINK_HOST`; falls back to `API_PUBLIC_URL`).
   *
   * Omitting `sms` entirely (or configuring no provider) installs an inert stub
   * SMS service — an existing deploy without Twilio creds boots unchanged.
   */
  sms?: {
    provider?: SmsProvider;
    providers?: SmsProvider[];
    defaultProvider?: string;
    templates?: SmsTemplateRegistry;
    from?: string;
    stopFooter?: string | false;
    optOutReplies?: boolean;
    linkTracking?: boolean;
    linkHost?: string;
  };
  /**
   * What `GET /v1/contacts/me` may hand back to a browser.
   *
   * - `publicProperties` — EXACT `contacts.properties` keys the browser may
   *   read. No wildcard, no prefix match. Anything not listed is omitted.
   * - `exposeEmail` — include the contact's email address in the response.
   *
   * Defaults are closed (`[]` / `false`): with no `contacts` option the route
   * answers `{ identified: false, traits: {} }` for everyone.
   */
  contacts?: {
    publicProperties?: string[];
    exposeEmail?: boolean;
  };
  /**
   * Account linking (Steam, Twitch, or your own `defineAccountLink` provider).
   * The engine owns the stateful flow (state tokens, the link store,
   * versioning, hooks, outbound events); a provider is only the two proof
   * wires (authorize URL + callback → proven identity).
   */
  accountLinks?: {
    /** Register MANY providers. Merged AFTER env presets, so a same-id provider wins. */
    providers?: AccountLinkProvider[];
    /** In-process hooks. beforeLink is fail-closed; afterLink/afterUnlink fail-open (DECISIONS §9). */
    hooks?: AccountLinkHooks;
    /**
     * Extra allowed origins, concatenated AFTER ACCOUNT_LINK_ALLOWED_ORIGINS and
     * parsed by the same rule. A malformed entry THROWS at boot. This is the ONE
     * allowlist: PRD 07 checks `returnTo` against it, PRD 10 uses it as the
     * `postMessage` targetOrigin set, and PRD 10 validates its `resultRedirect`
     * against it. PRD 10 CONSUMES this field and does not redeclare it.
     */
    allowedOrigins?: string[];
  };
  /**
   * Referral programs, authored with `defineReferral` (PRD 05). Pass the SAME
   * array in BOTH `index.ts` and `worker.ts`: the HTTP side runs the touch and
   * the bind, the worker side runs `getReferralLink` inside journeys.
   * Duplicate ids inside one array warn and last-writer-wins, like every other
   * registry merge. Omitted ⇒ referrals are entirely inert.
   */
  referrals?: DefinedReferral[];
  /**
   * Enrichment (Refinement) is a first-class provider kind mirroring
   * {@link email}/{@link sms}. The engine owns the cohesive refinement
   * pipeline (ledger → TTL/negative cache → budget cap → ingest write), and
   * the {@link EnrichmentProvider} (Apollo, Clay, …) is only the swappable
   * vendor wire under it.
   *
   * - `provider` — a single enrichment provider. Merged LAST (after env
   *   presets and `providers`), so it wins on id collision.
   * - `providers` — register MANY providers into the
   *   {@link EnrichmentProviderRegistry}.
   * - `defaultProvider` — the active provider id `refineContact()` looks up
   *   through. Resolves as `defaultProvider ?? ENRICHMENT_PROVIDER ?? "apollo"`.
   *   If it names an unregistered provider, the container throws at boot.
   *   When nothing is explicitly requested and exactly ONE provider is
   *   registered, that one is used (the SMS DX rule).
   *
   * Omitting `enrichment` entirely (or configuring no provider) leaves
   * refinement inert — a deploy with no enrichment is a valid deploy.
   */
  enrichment?: {
    provider?: EnrichmentProvider;
    providers?: EnrichmentProvider[];
    defaultProvider?: string;
  };
  /**
   * The OPTIONAL base-currency FX lens (docs/groups.md §Base-currency lens).
   * OFF unless a base currency resolves — with no `fx.baseCurrency` pin, no
   * Studio operator setting, and no env `BASE_CURRENCY`, nothing anywhere
   * converts.
   *
   * - `provider` — a BYO {@link FxRateProvider} rate source. WINS over the env
   *   presets entirely (the same consumer-over-env spirit as `analytics`,
   *   minus the registry — exactly one FX source resolves at boot; multiple
   *   simultaneous rate sources have no use case). Without it, env resolves:
   *   `FX_PROVIDER=frankfurter` → the ECB preset, else a set `FX_RATES` → the
   *   sovereign static preset, else no source (lens stays off).
   * - `baseCurrency` — the code-level PIN: wins over BOTH the Studio operator
   *   setting and env `BASE_CURRENCY` (the `defaults.timezone` pattern; also
   *   the test seam, since `env` is a process singleton). Without it the base
   *   resolves per call: Studio setting (explicit null there = lens OFF,
   *   beating env) → env `BASE_CURRENCY`.
   */
  fx?: {
    provider?: FxRateProvider;
    baseCurrency?: string;
  };
  /**
   * Code-first conversion-point definitions (plan §5.1) — `defineConversion`
   * results. Evaluated inside `ingestEvent` after every fresh event insert;
   * fired instances land in the `conversions` table. Every journey
   * `meta.goal` is boot-validated against this set (plus the seeded
   * "revenue" definition when active) — an unknown goal throws here.
   */
  conversions?: DefinedConversion[];
  /**
   * Code-first feature-flag definitions (`defineFlag()` results). Reconciled
   * into `flags` rows at boot (create-if-absent, disabled + rollout 0; contract
   * drift synced on code-origin rows; operator state never clobbered — see
   * `reconcileDefinedFlags`). Only the CONTRACT is expressed here; targeting /
   * rollout / enabling are DB/operator-owned. Wire in BOTH `index.ts` and
   * `worker.ts` so both processes reconcile. Defaults to none.
   */
  flags?: DefinedFlag[];
  /**
   * Conversion DESTINATIONS (plan §5.2) — ad-platform feedback providers
   * (`defineConversionDestination`; Meta CAPI is the reference). Referenced
   * by id from `defineConversion({ destinations })`.
   */
  conversionDestinations?: ConversionDestination[];
  /**
   * CRM sync providers — the pluggable
   * layer that pushes leads INTO client CRMs and lands pipeline stage changes
   * + deal values back on the event spine as `funnel.stage_changed`. Register
   * one (`provider`) or many (`providers`); each is webhook-served at
   * `POST /v1/webhooks/crm/:providerId` and polled for reconciliation where
   * it implements `poll`. No "active" selection — many CRMs sync at once.
   */
  crm?: {
    provider?: CrmProvider;
    providers?: CrmProvider[];
    /**
     * Per-provider stage maps: native `(pipelineId|'*') → stageId → canonical
     * stage` — the one-CRM-no-funnels 3-liner. Desugars into `crmPipeline`
     * bindings on the synthesized `"default"` funnel. Unmapped stages record
     * native ids and warn (the provider's won/lost status hint still resolves
     * sold/lost). Every mapped value must be a ladder stage or `"lost"` —
     * validated at boot.
     */
    stageMaps?: Record<string, CrmStageMap>;
    /**
     * YOUR canonical funnel's stages, in rank order — replaces the built-in
     * `lead → contacted → survey_booked → quoted → sold`. Same entries as
     * `defineFunnel`: plain strings, or objects carrying `milestone` (and
     * `on` event triggers). All-string arrays get the legacy money defaults
     * (soldStage = last stage, quotedStage = a stage literally named
     * "quoted"); any object entry makes milestones explicit-only. `"lost"`
     * stays the implicit terminal. Zero migration: only new stage events
     * re-rank.
     */
    stages?: FunnelStageEntry[];
  };
  /**
   * Funnels as code-first primitives (§5b.4) — `defineFunnel` results. Each
   * claims CRM traffic via its `bindings` (provider, pipeline) pairs;
   * overlapping claims throw at boot. The `crm.{stages,stageMaps}` group
   * above is sugar for a single `"default"` funnel and composes with these.
   */
  funnels?: DefinedFunnel[];
  /**
   * The analytics provider(s) — provider-neutral since the
   * `AnalyticsProvider` contract (the analytics sibling of `EmailProvider`;
   * PostHog is the reference implementation, not the architecture). Its role
   * is deliberately NARROW — it is NOT the outbound-catalog firing path (the
   * email/contact/journey/bucket lifecycle fans out durably via DESTINATIONS
   * on the webhook spine). The ACTIVE provider serves:
   *
   * 1. The identity PULL — `getPersonProperties` for per-user timezone
   *    resolution at journey enrollment (`define-journey` / `lib/timezone.ts`).
   *    On PostHog this needs `POSTHOG_PERSONAL_API_KEY` (the phc_ project key
   *    is write-only by design); reads soft-fail to contact-property
   *    fallbacks without it.
   * 2. Person WRITES — `setPersonProperties` (the opt-in `bucket.syncToPostHog`
   *    mirror, and trait propagation). Rides the capture pipeline; no extra
   *    credential.
   *
   * Accepted shapes (mirrors `email`):
   * - a group: `{ provider?, providers?, defaultProvider? }` — register one or
   *   many `AnalyticsProvider`s; env presets (`analyticsProvidersFromEnv` —
   *   PostHog when `POSTHOG_API_KEY` is set) merge consumer-LAST;
   *   `defaultProvider` / env `ANALYTICS_PROVIDER` picks the active id
   *   (default `"posthog"`).
   * - a bare `AnalyticsProvider` — registered and made active.
   * - @deprecated a legacy `PostHogService` — wrapped via
   *   `wrapLegacyAnalyticsService` and made active.
   *
   * Lives at the top level (not under `email`) because the engine itself uses
   * it for the PULL.
   */
  analytics?:
    | PostHogService
    | AnalyticsProvider
    | {
        provider?: AnalyticsProvider;
        providers?: AnalyticsProvider[];
        defaultProvider?: string;
        eventMirror?: AnalyticsEventMirrorConfig;
      };
  /**
   * Code-defined outbound DESTINATIONS (Phase 3). Each is a
   * `defineDestination()` delivery-time transform keyed by its `meta.id`, which
   * the delivery task resolves by `webhook_endpoints.kind`. They are MERGED with
   * the env-enabled presets ({@link destinationsFromEnv}): a consumer
   * destination WINS over a preset of the same id (so you can override the
   * shipped `posthog`/`segment`/`slack` shapes). The `webhook` + `posthog`
   * presets are always present, so the no-regression signed-POST path can never
   * be turned off here. Installed as the process registry the self-booting
   * delivery task reads — and `createHogsendClient` runs in BOTH the API and
   * worker, so it is wired in both. Defaults to none (presets only).
   */
  destinations?: DefinedDestination[];
  /**
   * Code-defined inbound CONNECTORS (the unified umbrella). Each is a
   * `defineConnector()` of any transport. MERGED with `connectorsFromEnv` env
   * presets (consumer LAST ⇒ wins on id collision, mirroring destinations). The
   * legacy `webhookSources` array is folded in here as `transport:"webhook"`
   * connectors. Defaults to none.
   */
  connectors?: DefinedConnector[];
  /**
   * Connector OUTBOUND ACTIONS (e.g. `discordActions` from `@hogsend/plugin-discord`)
   * — journey-callable imperative actions registered into the
   * {@link ConnectorActionRegistry} and invoked via the standalone
   * `sendConnectorAction()`. Socket-free; independent of any inbound gateway
   * runtime. Defaults to none.
   */
  connectorActions?: DefinedConnectorAction[];
  /**
   * @deprecated pass `connectors` instead. Back-compat array of
   * `defineWebhookSource()` sources; converted to webhook-transport connectors.
   * Still also accepted by `createApp({ webhookSources })`.
   */
  webhookSources?: DefinedWebhookSource[];
  /**
   * Code-defined CONTACT SOURCES (`defineContactSource()`) — Clay/Attio/generic
   * webhook origins of cold "prospects". Each is lifted onto the webhook-source
   * umbrella (served at `POST /v1/webhooks/:sourceId`, provenance-stamped from
   * `meta.id`) AND registered in the {@link ContactSourceRegistry} so the engine
   * can classify sourced contacts + resolve their cold posture / write-back.
   * Wire in BOTH `index.ts` and `worker.ts`. Defaults to none.
   */
  contactSources?: DefinedContactSource[];
  /**
   * Auto-register the shipped webhook-source PRESETS (Clerk, Supabase, Stripe,
   * Segment) for every preset whose env secret is configured (gated further by
   * `ENABLED_WEBHOOK_PRESETS`). Set `false` to suppress env presets entirely.
   * Default `true`. (Mirrors — and is also honored from — the deprecated
   * `createApp({ enablePresets })` flag, which strips preset ids back out of the
   * registry when set there.)
   */
  enablePresets?: boolean;
  /**
   * Comma-separated ids (or `*`) controlling which journeys load. Defaults to
   * `env.ENABLED_JOURNEYS`.
   */
  enabledJourneys?: string;
  /**
   * Comma-separated ids (or `*`) controlling which buckets load. Defaults to
   * `env.ENABLED_BUCKETS`.
   */
  enabledBuckets?: string;
  /**
   * Comma-separated ids (or `*`) controlling which lists load. Defaults to
   * `env.ENABLED_LISTS`.
   */
  enabledLists?: string;
  /**
   * The client repo's migration journal for the `schema.client` health block.
   * Defaults to `{ entries: [] }` (empty client track ⇒ trivially in sync).
   */
  clientJournal?: JournalShape;
  /**
   * Declarative scheduling + delivery defaults.
   *
   * - `timezone` — global fallback IANA tz (e.g. "UTC"), the terminal step of
   *   the per-user tz resolution chain.
   * - `sendWindow` — quiet-hours window ("HH:mm".."HH:mm") auto-applied by
   *   `ctx.when` so scheduled instants land inside the window. Enforced ONLY at
   *   the scheduling layer; immediate transactional sends bypass it.
   * - `frequencyCap` — per-recipient send cap enforced in the mailer choke
   *   point. Opt-in; "transactional" is exempt by default.
   */
  defaults?: {
    timezone?: TimeZone;
    sendWindow?: SendWindow;
    frequencyCap?: FrequencyCapConfig;
  };
  /**
   * Genuinely advanced / test-only seams. You probably don't need these —
   * prefer the first-class `email` / `analytics` args above.
   * `mailer` replaces the engine-built {@link EmailService} wholesale (used by
   * tests to inject a mock); `auth`, `hatchet`, and `db` swap their respective
   * infrastructure singletons.
   */
  overrides?: {
    mailer?: EmailService;
    auth?: Auth;
    hatchet?: HatchetClient;
    db?: Database;
  };
}
