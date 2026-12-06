import { createDatabase } from "@hogsend/db";
import {
  activateStoredPosthogIfNeeded,
  buildAnalyticsSubsystem,
  buildEnrichmentSubsystem,
  buildFxSubsystem,
} from "./container/analytics-subsystem.js";
import { buildEmailSubsystem } from "./container/email-subsystem.js";
import {
  buildAccountLinksAndReferrals,
  buildAuthSubsystem,
  buildConnectorRegistries,
  buildConversionsFlagsAndLists,
  buildCrmAndFunnels,
  buildJourneysAndBuckets,
} from "./container/registries-subsystem.js";
import {
  buildSmsProviderRegistry,
  buildSmsSubsystem,
} from "./container/sms-subsystem.js";
import type {
  HogsendClient,
  HogsendClientOptions,
  HogsendDefaults,
} from "./container/types.js";
import { env } from "./env.js";
import { reconcileDefinedFlags } from "./flags/reconcile.js";
import { setClientScheduleDefaults } from "./journeys/client-defaults-singleton.js";
import { getJourneySourceLocations } from "./journeys/journey-source-locations-singleton.js";
import { getJourneySources } from "./journeys/journey-sources-singleton.js";
import { hatchet } from "./lib/hatchet.js";
import { createLogger } from "./lib/logger.js";
import { setReferralRuntime } from "./lib/referral-runtime.js";

export type {
  HogsendClient,
  HogsendClientOptions,
  HogsendDefaults,
} from "./container/types.js";

export function createHogsendClient(
  opts: HogsendClientOptions = {},
): HogsendClient {
  const logger = createLogger(env.LOG_LEVEL);
  const created = createDatabase({ url: env.DATABASE_URL });
  const db = opts.overrides?.db ?? created.db;

  // 1. Core domain registries: journeys, buckets (with reaction journeys + DB
  //    accessors), SMS provider discovery (for channel list synthesis), account
  //    links, referrals, CRM/funnels, conversions, feature flags, and lists.
  const { registry, bucketRegistry } = buildJourneysAndBuckets({
    opts,
    env,
    db,
  });
  const smsProviders = buildSmsProviderRegistry(opts, env);
  const {
    accountLinkProviders,
    accountLinkAllowedOrigins,
    accountLinkHooks,
    referrals,
  } = buildAccountLinksAndReferrals({ opts, env, logger });
  const { crmProviders, funnels } = buildCrmAndFunnels({ opts, logger });
  const { conversionRegistry, flagRegistry, listRegistry, definedLists } =
    buildConversionsFlagsAndLists({
      opts,
      env,
      logger,
      smsConfigured: smsProviders.count() > 0,
    });

  // 2. Scheduling defaults (exposed to durable journey tasks via singleton).
  const defaults: HogsendDefaults = {
    timezone: opts.defaults?.timezone ?? "UTC",
    sendWindow: opts.defaults?.sendWindow,
    frequencyCap: opts.defaults?.frequencyCap,
  };
  setClientScheduleDefaults({
    timezone: defaults.timezone,
    sendWindow: defaults.sendWindow,
  });

  // 3. Messaging & enrichment subsystems (fail-closed category/goal validation).
  const {
    emailProviders,
    emailProvider,
    domainStatus,
    templates,
    emailService,
  } = buildEmailSubsystem({
    opts,
    env,
    db,
    logger,
    defaults,
    listRegistry,
    definedLists,
    conversionRegistry,
  });

  const { smsProvider, smsService } = buildSmsSubsystem({
    opts,
    env,
    db,
    logger,
    defaults,
    smsProviders,
    domainStatus,
    listRegistry,
    definedLists,
  });

  const { enrichmentProviders, enrichmentProvider } = buildEnrichmentSubsystem({
    opts,
    env,
  });

  // 4. Auth, analytics, identity-attach, FX lens, and connectors/destinations.
  const auth = buildAuthSubsystem({ opts, env, db, emailService, logger });
  const { analyticsProviders, analytics, identity } = buildAnalyticsSubsystem({
    opts,
    env,
    db,
    logger,
  });
  const fx = buildFxSubsystem({ opts, env, db, logger });
  const {
    destinationRegistry,
    connectorRegistry,
    contactSourceRegistry,
    connectorActionRegistry,
  } = buildConnectorRegistries({ opts, env, db, logger });

  logger.debug(`Journey registry loaded: ${registry.count()} journeys`);
  logger.debug(`Bucket registry loaded: ${bucketRegistry.count()} buckets`);
  logger.debug(`List registry loaded: ${listRegistry.count()} lists`);
  logger.debug(
    `Destination registry loaded: ${destinationRegistry.count()} destinations`,
  );

  // 5. Referral runtime singleton for sites without a container reference.
  setReferralRuntime({
    referrals,
    db,
    baseUrl: env.API_PUBLIC_URL,
    hatchet,
    registry,
    logger,
    ...(analytics ? { analytics } : {}),
  });

  const client: HogsendClient = {
    env,
    logger,
    db,
    dbClient: created.client,
    auth,
    emailService,
    emailProviders,
    emailProvider,
    domainStatus,
    templates,
    smsService,
    smsProviders,
    smsProvider,
    accountLinkProviders,
    accountLinkHooks,
    accountLinkAllowedOrigins,
    referrals,
    enrichmentProviders,
    enrichmentProvider,
    crmProviders,
    funnels,
    flagRegistry,
    analyticsProviders,
    analytics,
    identity,
    fx,
    registry,
    journeySources: getJourneySources(),
    journeyConstants: {
      templates: opts.journeyConstants?.templates ?? {},
      events: opts.journeyConstants?.events ?? {},
    },
    journeySourceLocations: getJourneySourceLocations(),
    bucketRegistry,
    listRegistry,
    campaigns: opts.campaigns ?? [],
    connectorRegistry,
    contactSourceRegistry,
    connectorActionRegistry,
    hatchet: opts.overrides?.hatchet ?? hatchet,
    clientJournal: opts.clientJournal ?? { entries: [] },
    defaults,
    contactsConfig: {
      publicProperties: opts.contacts?.publicProperties ?? [],
      exposeEmail: opts.contacts?.exposeEmail ?? false,
    },
  };

  // 6. Non-blocking boot effects (skipped under NODE_ENV=test).
  activateStoredPosthogIfNeeded({
    client,
    analyticsProviders,
    env,
    db,
    logger,
  });

  const definedFlags = opts.flags ?? [];
  if (definedFlags.length > 0 && env.NODE_ENV !== "test") {
    void reconcileDefinedFlags({ client, flags: definedFlags }).catch((err) => {
      logger.warn("flags: reconcile (boot) failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  return client;
}
