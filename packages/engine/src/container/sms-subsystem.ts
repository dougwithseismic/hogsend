import type { SmsProvider } from "@hogsend/core";
import type { Database } from "@hogsend/db";
import type { SmsTemplateDefinition, SmsTemplateRegistry } from "@hogsend/sms";
import type { env as engineEnv } from "../env.js";
import type { DomainStatusService } from "../lib/domain-status.js";
import type { Logger } from "../lib/logger.js";
import { setSmsService } from "../lib/sms.js";
import { createTrackedSmsSender } from "../lib/sms-mailer.js";
import { SmsProviderRegistry } from "../lib/sms-provider-registry.js";
import { smsProvidersFromEnv } from "../lib/sms-providers-from-env.js";
import type { SmsService } from "../lib/sms-service-types.js";
import type { ListRegistry } from "../lists/registry.js";
import type { HogsendClientOptions, HogsendDefaults } from "./types.js";
import { validateListCategory } from "./validation.js";

/**
 * The inert SMS service installed when no SMS provider is configured. `render`
 * still works (templates need no provider); `send` throws an actionable error;
 * `handleWebhook` is a no-op (a stray webhook can't dispatch without a provider).
 */
export function createStubSmsService(): SmsService {
  const notConfigured = () => {
    throw new Error(
      "No SMS provider configured. Set TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN and SMS_FROM, or pass sms.provider to createHogsendClient.",
    );
  };
  return {
    async send() {
      return notConfigured();
    },
    async sendRaw() {
      return notConfigured();
    },
    async render() {
      return notConfigured();
    },
    async handleWebhook(event) {
      return { type: event.type, handled: false };
    },
  };
}

/**
 * Builds the SMS provider registry early (before channel list synthesis) so the
 * `sms` opt-out channel is minted iff an SMS provider is configured.
 */
export function buildSmsProviderRegistry(
  opts: HogsendClientOptions,
  env: typeof engineEnv,
): SmsProviderRegistry {
  return new SmsProviderRegistry([
    ...smsProvidersFromEnv(env),
    ...(opts.sms?.providers ?? []),
    ...(opts.sms?.provider ? [opts.sms.provider] : []),
  ]);
}

export interface SmsSubsystemResult {
  smsProvider: SmsProvider | undefined;
  smsService: SmsService;
}

/**
 * Resolves the active SMS provider, validates SMS template categories, builds
 * the tracked SMS sender (or inert stub), and installs the SMS service singleton.
 */
export function buildSmsSubsystem(params: {
  opts: HogsendClientOptions;
  env: typeof engineEnv;
  db: Database;
  logger: Logger;
  defaults: HogsendDefaults;
  smsProviders: SmsProviderRegistry;
  domainStatus: DomainStatusService;
  listRegistry: ListRegistry;
  definedLists: Map<string, boolean>;
}): SmsSubsystemResult {
  const {
    opts,
    env,
    db,
    logger,
    defaults,
    smsProviders,
    domainStatus,
    listRegistry,
    definedLists,
  } = params;

  const smsTemplates = opts.sms?.templates ?? ({} as SmsTemplateRegistry);
  const smsActiveId = opts.sms?.defaultProvider ?? env.SMS_PROVIDER ?? "twilio";
  const smsExplicit = Boolean(opts.sms?.defaultProvider ?? env.SMS_PROVIDER);
  let smsProvider = smsProviders.get(smsActiveId);

  if (!smsProvider && !smsExplicit && smsProviders.count() === 1) {
    smsProvider = smsProviders.getAll()[0];
  }
  if (smsExplicit && !smsProvider) {
    throw new Error(
      `SMS provider "${smsActiveId}" is not registered (registered: ${
        smsProviders
          .getAll()
          .map((p) => p.meta.id)
          .join(", ") || "none"
      }). Set TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN and SMS_FROM, or pass sms.provider.`,
    );
  }

  for (const [templateKey, def] of Object.entries(smsTemplates)) {
    const category = (def as SmsTemplateDefinition | undefined)?.category;
    if (!category) continue;
    validateListCategory({
      owner: `SMS template "${templateKey}"`,
      category,
      listRegistry,
      definedLists,
      logger,
    });
  }

  const smsService: SmsService = smsProvider
    ? createTrackedSmsSender(
        {
          defaultFrom: opts.sms?.from ?? env.SMS_FROM,
          templates: smsTemplates,
          db,
          frequencyCap: defaults.frequencyCap,
          logger,
          stopFooter: opts.sms?.stopFooter,
          optOutReplies: opts.sms?.optOutReplies,
          testMode: () =>
            env.HOGSEND_TEST_MODE === "true" ||
            (env.HOGSEND_TEST_MODE === "auto" &&
              domainStatus.testModeCached().active),
          testPhone: env.HOGSEND_TEST_PHONE,
          linkTracking:
            opts.sms?.linkTracking ?? env.SMS_LINK_TRACKING !== "false",
          linkHost: (
            opts.sms?.linkHost ??
            env.SMS_LINK_HOST ??
            env.API_PUBLIC_URL
          ).replace(/\/+$/, ""),
        },
        { provider: smsProvider },
      )
    : createStubSmsService();

  setSmsService(smsService);

  return { smsProvider, smsService };
}
