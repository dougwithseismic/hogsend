import type { EmailProvider } from "@hogsend/core";
import type { Database } from "@hogsend/db";
import type { TemplateDefinition, TemplateRegistry } from "@hogsend/email";
import type { env as engineEnv } from "../env.js";
import type { ConversionRegistry } from "../lib/conversions.js";
import {
  createDomainStatusService,
  type DomainStatusService,
} from "../lib/domain-status.js";
import { setEmailService } from "../lib/email.js";
import { EmailProviderRegistry } from "../lib/email-provider-registry.js";
import { emailProvidersFromEnv } from "../lib/email-providers-from-env.js";
import type { EmailService } from "../lib/email-service-types.js";
import type { Logger } from "../lib/logger.js";
import { createTrackedMailer } from "../lib/mailer.js";
import { prepareTrackedHtml } from "../lib/tracking.js";
import { createUnconfiguredEmailProvider } from "../lib/unconfigured-email-provider.js";
import type { ListRegistry } from "../lists/registry.js";
import type { HogsendClientOptions, HogsendDefaults } from "./types.js";
import {
  validateJourneyCategories,
  validateJourneyGoals,
  validateListCategory,
} from "./validation.js";

export interface EmailSubsystemResult {
  emailProviders: EmailProviderRegistry;
  emailProvider: EmailProvider;
  domainStatus: DomainStatusService;
  templates: TemplateRegistry;
  emailService: EmailService;
}

/**
 * Builds the email provider registry, resolves the active provider (falling
 * back to the inert unconfigured stub only when zero providers are configured
 * and none was explicitly requested), primes cached domain status, boot-validates
 * template/journey categories and journey goals, and installs the tracked mailer
 * singleton.
 */
export function buildEmailSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
  defaults: HogsendDefaults;
  listRegistry: ListRegistry;
  definedLists: Map<string, boolean>;
  conversionRegistry: ConversionRegistry;
}): EmailSubsystemResult {
  const {
    opts,
    env,
    db,
    logger,
    defaults,
    listRegistry,
    definedLists,
    conversionRegistry,
  } = params;

  const emailProviders = new EmailProviderRegistry([
    ...emailProvidersFromEnv(env),
    ...(opts.email?.providers ?? []),
    ...(opts.email?.provider ? [opts.email.provider] : []),
  ]);

  const explicitId = opts.email?.defaultProvider ?? env.EMAIL_PROVIDER;
  const activeId = explicitId ?? "resend";
  let provider = emailProviders.get(activeId);

  if (!provider) {
    if (explicitId !== undefined || emailProviders.count() > 0) {
      throw new Error(
        `email provider "${activeId}" is not registered (registered: ${emailProviders
          .getAll()
          .map((p) => p.meta?.id ?? "resend")
          .join(", ")})`,
      );
    }
    provider = createUnconfiguredEmailProvider();
    logger.warn(
      "no email provider configured — email sends will fail until RESEND_API_KEY (or POSTMARK_SERVER_TOKEN with EMAIL_PROVIDER=postmark) is set. Everything else works without one.",
    );
  }

  if (provider.capabilities?.nativeTracking === true) {
    logger.warn(
      `provider ${
        provider.meta?.id ?? "resend"
      } can't disable its native open/click tracking per-send (account-level setting) — if it's enabled in the provider dashboard, turn it off there; first-party tracking is Hogsend's source of truth.`,
    );
  }

  const domainStatus = createDomainStatusService({ provider, env, logger });
  if (env.NODE_ENV !== "test") {
    domainStatus.refreshIfStale();
  }

  const templates = opts.email?.templates ?? ({} as TemplateRegistry);

  for (const [templateKey, def] of Object.entries(templates)) {
    const category = (def as TemplateDefinition | undefined)?.category;
    if (!category) continue;
    validateListCategory({
      owner: `Email template "${templateKey}"`,
      category,
      listRegistry,
      definedLists,
      logger,
    });
  }

  validateJourneyCategories({
    journeys: opts.journeys ?? [],
    listRegistry,
    definedLists,
    logger,
  });

  validateJourneyGoals({
    journeys: opts.journeys ?? [],
    conversionRegistry,
  });

  const emailService =
    opts.overrides?.mailer ??
    createTrackedMailer(
      {
        defaultFrom: env.EMAIL_FROM ?? env.RESEND_FROM_EMAIL,
        templates,
        db,
        bounceThreshold: 3,
        baseUrl: env.API_PUBLIC_URL,
        frequencyCap: defaults.frequencyCap,
        logger,
      },
      {
        provider,
        prepareTrackedHtml,
        domainStatus,
      },
    );

  setEmailService(emailService);

  return {
    emailProviders,
    emailProvider: provider,
    domainStatus,
    templates,
    emailService,
  };
}
