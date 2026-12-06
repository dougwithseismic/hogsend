import type {
  AnalyticsEventMirrorConfig,
  AnalyticsProvider,
  EnrichmentProvider,
  PostHogService,
} from "@hogsend/core";
import type { Database } from "@hogsend/db";
import type { env as engineEnv } from "../env.js";
import {
  isAnalyticsProvider,
  wrapLegacyAnalyticsService,
} from "../lib/analytics-adapter.js";
import { AnalyticsProviderRegistry } from "../lib/analytics-provider-registry.js";
import {
  analyticsProvidersFromEnv,
  buildStoredPosthogProvider,
} from "../lib/analytics-providers-from-env.js";
import {
  setAnalytics,
  setAnalyticsEventMirror,
} from "../lib/analytics-singleton.js";
import { EnrichmentProviderRegistry } from "../lib/enrichment-provider-registry.js";
import { enrichmentProvidersFromEnv } from "../lib/enrichment-providers-from-env.js";
import { setEnrichmentProviders } from "../lib/enrichment-registry-singleton.js";
import { createFxLens, type FxLens, fxProviderFromEnv } from "../lib/fx.js";
import {
  createIdentityService,
  type IdentityService,
} from "../lib/identity-service.js";
import type { Logger } from "../lib/logger.js";
import {
  FX_SETTINGS_KEY,
  type FxSetting,
  getOperatorSetting,
} from "../lib/operator-settings.js";
import type { HogsendClient, HogsendClientOptions } from "./types.js";

export interface EnrichmentSubsystemResult {
  enrichmentProviders: EnrichmentProviderRegistry;
  enrichmentProvider: EnrichmentProvider | undefined;
}

/**
 * Builds the enrichment provider registry (Refinement), resolves the active
 * provider, and installs the process singleton for `refineContact()`.
 */
export function buildEnrichmentSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
}): EnrichmentSubsystemResult {
  const { opts, env } = params;

  const enrichmentProviders = new EnrichmentProviderRegistry([
    ...enrichmentProvidersFromEnv(env),
    ...(opts.enrichment?.providers ?? []),
    ...(opts.enrichment?.provider ? [opts.enrichment.provider] : []),
  ]);
  const enrichmentActiveId =
    opts.enrichment?.defaultProvider ?? env.ENRICHMENT_PROVIDER ?? "apollo";
  const enrichmentExplicit = Boolean(
    opts.enrichment?.defaultProvider ?? env.ENRICHMENT_PROVIDER,
  );
  let enrichmentProvider = enrichmentProviders.get(enrichmentActiveId);
  if (
    !enrichmentProvider &&
    !enrichmentExplicit &&
    enrichmentProviders.count() === 1
  ) {
    enrichmentProvider = enrichmentProviders.getAll()[0];
  }
  if (enrichmentExplicit && !enrichmentProvider) {
    throw new Error(
      `enrichment provider "${enrichmentActiveId}" is not registered (registered: ${
        enrichmentProviders
          .getAll()
          .map((p) => p.meta.id)
          .join(", ") || "none"
      }). Set APOLLO_API_KEY (with @hogsend/plugin-apollo installed), or pass enrichment.provider.`,
    );
  }
  setEnrichmentProviders(enrichmentProviders, enrichmentProvider);

  return { enrichmentProviders, enrichmentProvider };
}

export interface AnalyticsSubsystemResult {
  analyticsProviders: AnalyticsProviderRegistry;
  analytics: AnalyticsProvider | undefined;
  identity: IdentityService;
}

/**
 * Resolves the analytics provider registry, active provider, event mirror
 * policy, process singletons, and identity-attach service.
 */
export function buildAnalyticsSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
}): AnalyticsSubsystemResult {
  const { opts, env, db, logger } = params;

  const analyticsOpt = opts.analytics;
  const analyticsGroup =
    analyticsOpt &&
    !isAnalyticsProvider(analyticsOpt as AnalyticsProvider) &&
    typeof (analyticsOpt as PostHogService).captureEvent !== "function"
      ? (analyticsOpt as {
          provider?: AnalyticsProvider;
          providers?: AnalyticsProvider[];
          defaultProvider?: string;
          eventMirror?: AnalyticsEventMirrorConfig;
        })
      : undefined;

  const analyticsProviders = new AnalyticsProviderRegistry([
    ...analyticsProvidersFromEnv(env, { db, logger }),
    ...(analyticsGroup?.providers ?? []),
    ...(analyticsGroup?.provider ? [analyticsGroup.provider] : []),
  ]);

  let analytics: AnalyticsProvider | undefined;
  if (analyticsOpt && !analyticsGroup) {
    analytics = isAnalyticsProvider(analyticsOpt as AnalyticsProvider)
      ? (analyticsOpt as AnalyticsProvider)
      : wrapLegacyAnalyticsService(analyticsOpt as PostHogService);
    analyticsProviders.register(analytics);
  } else {
    const activeId = analyticsGroup?.defaultProvider ?? env.ANALYTICS_PROVIDER;
    const explicitlyRequested = Boolean(
      analyticsGroup?.defaultProvider ?? process.env.ANALYTICS_PROVIDER,
    );
    analytics = analyticsProviders.get(activeId);
    if (explicitlyRequested && !analytics) {
      throw new Error(
        `analytics provider "${activeId}" is not registered (registered: ${analyticsProviders
          .getAll()
          .map((p) => p.meta.id)
          .join(", ")})`,
      );
    }
  }

  if (
    analytics &&
    !analytics.capabilities.oauth &&
    !analytics.capabilities.personReads
  ) {
    logger.info(
      `analytics provider "${analytics.meta.id}" has person reads DISABLED — ` +
        "timezone resolution falls back to contact properties. For PostHog, " +
        "set POSTHOG_PERSONAL_API_KEY or run `hogsend connect posthog`. " +
        "Docs: https://hogsend.com/docs/guides/analytics-access",
    );
  }

  setAnalytics(analytics);

  const eventMirror: AnalyticsEventMirrorConfig = {
    enabled:
      env.ANALYTICS_EVENT_MIRROR != null
        ? env.ANALYTICS_EVENT_MIRROR === "true"
        : (analyticsGroup?.eventMirror?.enabled ?? false),
    allow: analyticsGroup?.eventMirror?.allow,
    deny: analyticsGroup?.eventMirror?.deny,
  };
  setAnalyticsEventMirror(eventMirror);

  const identity = createIdentityService({ db, analytics, logger });

  return { analyticsProviders, analytics, identity };
}

/**
 * Builds the optional base-currency FX lens (code pin > operator setting >
 * `BASE_CURRENCY` env).
 */
export function buildFxSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
}): FxLens {
  const { opts, env, db, logger } = params;
  const fxPin = opts.fx?.baseCurrency;
  return createFxLens({
    resolveBaseCurrency: async () => {
      if (fxPin !== undefined) return fxPin;
      const setting = await getOperatorSetting<FxSetting>(db, FX_SETTINGS_KEY);
      if (setting) return setting.baseCurrency;
      return env.BASE_CURRENCY ?? null;
    },
    provider: opts.fx?.provider ?? fxProviderFromEnv(env, { db, logger }),
    logger,
  });
}

/**
 * Boot-time async reader for `hogsend connect posthog`'s persisted `phc_`
 * credential. Fire-and-forget; skipped under `NODE_ENV=test`.
 */
export function activateStoredPosthogIfNeeded(params: {
  client: HogsendClient;
  analyticsProviders: AnalyticsProviderRegistry;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
}): void {
  const { client, analyticsProviders, env, db, logger } = params;
  if (client.analytics || env.POSTHOG_API_KEY || env.NODE_ENV === "test") {
    return;
  }
  void buildStoredPosthogProvider({ env, db, logger })
    .then((provider) => {
      if (!provider) return;
      if (client.analytics || analyticsProviders.get("posthog")) return;
      analyticsProviders.register(provider);
      client.analytics = provider;
      setAnalytics(provider);
      client.identity = createIdentityService({
        db,
        analytics: provider,
        logger,
      });
      logger.info(
        'analytics provider "posthog" activated from the stored `hogsend connect posthog` credential — outbound capture is live without POSTHOG_API_KEY.',
      );
    })
    .catch(() => {});
}
