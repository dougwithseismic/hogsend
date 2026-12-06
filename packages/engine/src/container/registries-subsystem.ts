import {
  type AccountLinkHooks,
  crmPipeline,
  DEFAULT_FUNNEL_ID,
  DEFAULT_PIPELINE_LADDER,
  defineFunnel,
} from "@hogsend/core";
import type { BucketRegistry, JourneyRegistry } from "@hogsend/core/registry";
import type { Database } from "@hogsend/db";
import { createBucketAccessor } from "../buckets/bucket-access.js";
import {
  buildBucketRegistry,
  collectBucketReactionJourneys,
} from "../buckets/registry.js";
import {
  ConnectorActionRegistry,
  setConnectorActionRegistry,
} from "../connectors/action-registry-singleton.js";
import { connectorsFromEnv } from "../connectors/presets/index.js";
import {
  ConnectorRegistry,
  setConnectorRegistry,
} from "../connectors/registry-singleton.js";
import { destinationsFromEnv } from "../destinations/presets/index.js";
import {
  DestinationRegistry,
  setDestinationRegistry,
} from "../destinations/registry-singleton.js";
import type { env as engineEnv } from "../env.js";
import { buildJourneyRegistry } from "../journeys/registry.js";
import { parseAllowedOrigins } from "../lib/account-link-origins.js";
import { AccountLinkProviderRegistry } from "../lib/account-link-provider-registry.js";
import { accountLinksFromEnv } from "../lib/account-links-from-env.js";
import { type Auth, createAuth } from "../lib/auth.js";
import {
  ConversionDestinationRegistry,
  setConversionDestinations,
  setConversionDispatchTask,
} from "../lib/conversion-dispatch.js";
import {
  ConversionRegistry,
  defaultRevenueConversion,
  setConversionRegistry,
} from "../lib/conversions.js";
import { CrmProviderRegistry } from "../lib/crm-provider-registry.js";
import { setCrmSyncConfig } from "../lib/crm-registry-singleton.js";
import type { EmailService } from "../lib/email-service-types.js";
import { FlagRegistry, setFlagRegistry } from "../lib/flags-registry.js";
import { FunnelRegistry } from "../lib/funnel-registry.js";
import type { Logger } from "../lib/logger.js";
import { createRedisSecondaryStorage, getRedis } from "../lib/redis.js";
import { ReferralRegistry } from "../lib/referral-registry.js";
import { sendResetPasswordEmail } from "../lib/reset-email.js";
import { seedPostHogDestination } from "../lib/seed-posthog-destination.js";
import { synthesizeChannelLists } from "../lists/channels.js";
import { buildListRegistry, type ListRegistry } from "../lists/registry.js";
import { contactSourceToWebhookSource } from "../sources/define-contact-source.js";
import {
  buildContactSourceRegistry,
  type ContactSourceRegistry,
} from "../sources/registry.js";
import { webhookSourceToConnector } from "../webhook-sources/define-webhook-source.js";
import { dispatchConversionTask } from "../workflows/dispatch-conversion.js";
import type { HogsendClientOptions } from "./types.js";
import { validateContactSourceSecrets } from "./validation.js";

/**
 * Builds the journey and bucket registries (including bucket reaction journeys
 * and container-bound bucket accessors).
 */
export function buildJourneysAndBuckets(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
}): {
  registry: JourneyRegistry;
  bucketRegistry: BucketRegistry;
} {
  const { opts, env, db } = params;

  const buckets = opts.buckets ?? [];
  const enabledBuckets = opts.enabledBuckets ?? env.ENABLED_BUCKETS;
  const reactionJourneys = collectBucketReactionJourneys(
    buckets,
    enabledBuckets,
  );

  const registry = buildJourneyRegistry(
    opts.journeys ?? [],
    opts.enabledJourneys ?? env.ENABLED_JOURNEYS,
    reactionJourneys.map((r) => r.meta.id),
  );

  const bucketRegistry = buildBucketRegistry(buckets, enabledBuckets);

  for (const reaction of reactionJourneys) {
    registry.register(reaction.meta);
  }

  const enabledIds = new Set(bucketRegistry.getAll().map((b) => b.id));
  for (const bucket of buckets) {
    if (!enabledIds.has(bucket.meta.id)) continue;
    const accessor = createBucketAccessor(bucket.meta.id, () => db);
    bucket.count = accessor.count;
    bucket.has = accessor.has;
    bucket.members = accessor.members;
    bucket.membersIterator = accessor.membersIterator;
  }

  return { registry, bucketRegistry };
}

/**
 * Builds account-link providers, allowed origins, hooks, and referral registry,
 * emitting boot-time warnings for duplicate ids, missing allowlist, or missing
 * Redis when hosted account linking is configured.
 */
export function buildAccountLinksAndReferrals(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  logger: Logger;
}): {
  accountLinkProviders: AccountLinkProviderRegistry;
  accountLinkAllowedOrigins: string[];
  accountLinkHooks: AccountLinkHooks;
  referrals: ReferralRegistry;
} {
  const { opts, env, logger } = params;

  const consumerAccountLinkProviders = opts.accountLinks?.providers ?? [];
  const seenAccountLinkIds = new Set<string>();
  for (const provider of consumerAccountLinkProviders) {
    const id = provider.meta?.id;
    if (!id) continue;
    if (seenAccountLinkIds.has(id)) {
      logger.warn(
        `accountLinks.providers contains "${id}" more than once — the last one wins (last-writer-wins on meta.id)`,
      );
    }
    seenAccountLinkIds.add(id);
  }

  const accountLinkEnv = accountLinksFromEnv(env, {
    consumerOptedIn: opts.accountLinks !== undefined,
  });
  for (const warning of accountLinkEnv.warnings) logger.warn(warning);
  const accountLinkProviders = new AccountLinkProviderRegistry([
    ...accountLinkEnv.providers,
    ...consumerAccountLinkProviders,
  ]);
  const accountLinkAllowedOrigins = parseAllowedOrigins([
    ...(env.ACCOUNT_LINK_ALLOWED_ORIGINS?.split(",") ?? []),
    ...(opts.accountLinks?.allowedOrigins ?? []),
  ]);
  const accountLinkHooks: AccountLinkHooks = opts.accountLinks?.hooks ?? {};

  const seenReferralIds = new Set<string>();
  for (const referral of opts.referrals ?? []) {
    if (seenReferralIds.has(referral.id)) {
      logger.warn(
        `referrals contains "${referral.id}" more than once — the last one wins (last-writer-wins on id)`,
      );
    }
    seenReferralIds.add(referral.id);
  }
  const referrals = new ReferralRegistry(opts.referrals ?? []);

  if (
    accountLinkProviders.count() > 0 &&
    accountLinkAllowedOrigins.length === 0
  ) {
    logger.warn(
      "account link providers are registered but no allowed origin is configured — no returnTo will be accepted and no postMessage will be sent. Set ACCOUNT_LINK_ALLOWED_ORIGINS (or accountLinks.allowedOrigins)",
    );
  }
  if (accountLinkProviders.count() > 0 && !process.env.REDIS_URL) {
    logger.warn(
      "account link providers are registered but redis is not connected — the hosted flow fails closed and /v1/accounts/:provider/start and /callback will answer 503. Set REDIS_URL",
    );
  }

  return {
    accountLinkProviders,
    accountLinkAllowedOrigins,
    accountLinkHooks,
    referrals,
  };
}

/**
 * Builds CRM providers + funnels (including the synthesized `"default"` funnel
 * from `crm.{stages,stageMaps}` sugar) and installs the CRM sync singleton.
 */
export function buildCrmAndFunnels(params: {
  opts: HogsendClientOptions;
  logger: Logger;
}): {
  crmProviders: CrmProviderRegistry;
  funnels: FunnelRegistry;
} {
  const { opts, logger } = params;

  const crmProviders = new CrmProviderRegistry([
    ...(opts.crm?.providers ?? []),
    ...(opts.crm?.provider ? [opts.crm.provider] : []),
  ]);

  const authoredFunnels = opts.funnels ?? [];
  const authoredDefault = authoredFunnels.some(
    (f) => f.meta.id === DEFAULT_FUNNEL_ID,
  );
  const crmSugarPresent = Boolean(opts.crm?.stages || opts.crm?.stageMaps);
  if (authoredDefault && crmSugarPresent) {
    logger.warn(
      'crm.{stages,stageMaps} are IGNORED because a funnel with id "default" is authored — move that config into the funnel',
    );
  }
  const defaultFunnel = authoredDefault
    ? undefined
    : defineFunnel({
        id: DEFAULT_FUNNEL_ID,
        stages: opts.crm?.stages ?? [...DEFAULT_PIPELINE_LADDER.stages],
        bindings: Object.entries(opts.crm?.stageMaps ?? {}).flatMap(
          ([providerId, map]) =>
            Object.entries(map).map(([pipelineId, stages]) =>
              crmPipeline({
                provider: providerId,
                pipeline: pipelineId,
                stages,
              }),
            ),
        ),
      });
  const funnels = new FunnelRegistry([
    ...authoredFunnels,
    ...(defaultFunnel ? [defaultFunnel] : []),
  ]);

  setCrmSyncConfig({ registry: crmProviders, funnels });

  return { crmProviders, funnels };
}

/**
 * Builds conversions, feature flags, and email/channel preference list
 * registries and installs their process singletons.
 */
export function buildConversionsFlagsAndLists(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  logger: Logger;
  smsConfigured: boolean;
}): {
  conversionRegistry: ConversionRegistry;
  flagRegistry: FlagRegistry;
  listRegistry: ListRegistry;
  definedLists: Map<string, boolean>;
} {
  const { opts, env, logger, smsConfigured } = params;

  const authoredConversions = opts.conversions ?? [];
  const seedDefaultRevenue =
    process.env.HOGSEND_DEFAULT_REVENUE_CONVERSION !== "false" &&
    !authoredConversions.some((def) => def.meta.id === "revenue");
  const conversionRegistry = new ConversionRegistry(
    seedDefaultRevenue
      ? [...authoredConversions, defaultRevenueConversion]
      : authoredConversions,
  );
  setConversionRegistry(conversionRegistry);
  setConversionDestinations(
    new ConversionDestinationRegistry(opts.conversionDestinations ?? []),
  );

  const flagRegistry = new FlagRegistry(opts.flags ?? [], logger);
  setFlagRegistry(flagRegistry);
  if (!opts.overrides?.hatchet) {
    setConversionDispatchTask(dispatchConversionTask);
  }

  const channelLists = synthesizeChannelLists(opts.connectorActions ?? [], {
    sms: smsConfigured,
  });
  const listRegistry = buildListRegistry(
    opts.lists ?? [],
    opts.enabledLists ?? env.ENABLED_LISTS,
    channelLists,
  );
  const definedLists = new Map(
    (opts.lists ?? []).map((l) => [l.meta.id, l.meta.defaultOptIn] as const),
  );

  return { conversionRegistry, flagRegistry, listRegistry, definedLists };
}

/**
 * Builds better-auth with optional Redis secondary storage (only when
 * `process.env.REDIS_URL` is explicitly configured) and reset-password email
 * delivery wired directly to the container's `emailService`.
 */
export function buildAuthSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  emailService: EmailService;
  logger: Logger;
}): Auth {
  const { opts, env, db, emailService, logger } = params;

  const authSecondaryStorage = process.env.REDIS_URL
    ? createRedisSecondaryStorage(getRedis())
    : undefined;

  return (
    opts.overrides?.auth ??
    createAuth({
      db,
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      cookiePrefix: env.AUTH_COOKIE_PREFIX,
      secondaryStorage: authSecondaryStorage,
      trustedOrigins: Array.from(
        new Set(
          [
            env.API_PUBLIC_URL,
            ...(env.BETTER_AUTH_TRUSTED_ORIGINS?.split(",") ?? []),
          ]
            .map((o) => o.trim())
            .filter(Boolean),
        ),
      ),
      sendResetPassword: async ({ user, url }) => {
        await sendResetPasswordEmail({
          to: user.email,
          url,
          emailService,
          logger,
        });
      },
    })
  );
}

/**
 * Builds outbound destination, inbound connector, contact-source, and connector
 * action registries, validates reserved webhook ids and contact-source secrets,
 * and triggers the optional PostHog destination auto-seed.
 */
export function buildConnectorRegistries(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
}): {
  destinationRegistry: DestinationRegistry;
  connectorRegistry: ConnectorRegistry;
  contactSourceRegistry: ContactSourceRegistry;
  connectorActionRegistry: ConnectorActionRegistry;
} {
  const { opts, env, db, logger } = params;

  const destinations = [
    ...destinationsFromEnv(env),
    ...(opts.destinations ?? []),
  ];
  const destinationRegistry = new DestinationRegistry(destinations);
  setDestinationRegistry(destinationRegistry);

  const enablePresets = opts.enablePresets ?? true;
  const connectorList = [
    ...(enablePresets ? connectorsFromEnv(env) : []),
    ...(opts.webhookSources ?? []).map(webhookSourceToConnector),
    ...(opts.contactSources ?? [])
      .map(contactSourceToWebhookSource)
      .map(webhookSourceToConnector),
    ...(opts.connectors ?? []),
  ];
  for (const connector of connectorList) {
    if (
      (connector.meta.transport ?? "webhook") === "webhook" &&
      (connector.meta.id === "email" ||
        connector.meta.id === "sms" ||
        connector.meta.id === "crm")
    ) {
      throw new Error(
        `Connector id "${connector.meta.id}" is reserved for the ` +
          "email/SMS/CRM-provider routes (POST /v1/webhooks/{email,sms,crm}/:providerId). " +
          "Rename the connector.",
      );
    }
  }
  const connectorRegistry = new ConnectorRegistry(connectorList);
  setConnectorRegistry(connectorRegistry);
  logger.debug(
    `Connector registry loaded: ${connectorRegistry.count()} connectors`,
  );

  const contactSourceRegistry = buildContactSourceRegistry(
    opts.contactSources ?? [],
  );
  validateContactSourceSecrets({
    contactSources: opts.contactSources ?? [],
    env,
    logger,
  });

  const connectorActionRegistry = new ConnectorActionRegistry(
    opts.connectorActions ?? [],
  );
  setConnectorActionRegistry(connectorActionRegistry);

  if (env.ENABLE_POSTHOG_DESTINATION && env.POSTHOG_API_KEY) {
    void seedPostHogDestination({
      db,
      logger,
      apiKey: env.POSTHOG_API_KEY,
      host: env.POSTHOG_HOST,
    }).catch((error: unknown) => {
      logger.warn("seedPostHogDestination failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  return {
    destinationRegistry,
    connectorRegistry,
    contactSourceRegistry,
    connectorActionRegistry,
  };
}
