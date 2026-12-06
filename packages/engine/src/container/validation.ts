import type { env as engineEnv } from "../env.js";
import type { DefinedJourney } from "../journeys/define-journey.js";
import type { ConversionRegistry } from "../lib/conversions.js";
import type { Logger } from "../lib/logger.js";
import { isReservedListId, RESERVED_LIST_IDS } from "../lists/define-list.js";
import type { ListRegistry } from "../lists/registry.js";
import type { DefinedContactSource } from "../sources/define-contact-source.js";

/**
 * Boot-validate ONE email-preference `category` against the resolvable list
 * namespace — shared by templates (email & SMS) and journeys so a category
 * typo/consent-flip is caught fail-CLOSED wherever a category is declared.
 *
 * Branch semantics:
 *  - CHANNEL list (`kind:"channel"`) → THROW.
 *  - reserved built-in (`transactional`/`journey`) → OK.
 *  - registered topic list → OK.
 *  - DEFINED but registry-EXCLUDED (ENABLED_LISTS) → THROW for an opt-in list
 *    (excluding it un-gates consent), WARN for an opt-out list.
 *  - unknown → THROW.
 */
export function validateListCategory(opts: {
  owner: string;
  category: string;
  listRegistry: ListRegistry;
  /** id → `defaultOptIn` for every DEFINED list (`opts.lists`), enabled or not. */
  definedLists: Map<string, boolean>;
  logger: Logger;
}): void {
  const { owner, category, listRegistry, definedLists, logger } = opts;

  if (listRegistry.isChannel(category)) {
    throw new Error(
      `${owner} uses category "${category}": a channel preference list gates a delivery transport, not an email topic — pick a topic list or a built-in category.`,
    );
  }
  if (isReservedListId(category)) return;
  if (listRegistry.has(category)) return;

  const definedOptIn = definedLists.get(category);
  if (definedOptIn !== undefined) {
    if (definedOptIn === false) {
      throw new Error(
        `${owner} has category "${category}", an OPT-IN email list (defaultOptIn:false) that is DEFINED but EXCLUDED from the active registry by ENABLED_LISTS. At send time an excluded list falls back to the legacy opt-in default, which UN-GATES consent — the opt-in email would ship to recipients who never subscribed. Re-enable the list in ENABLED_LISTS (or change the category) — disabling an opt-in list must not silently flip its consent gate open.`,
      );
    }
    logger.warn(
      `${owner} has category "${category}", a DEFINED email list EXCLUDED from the active registry by ENABLED_LISTS. It is an opt-out list (defaultOptIn:true), so send-time gating is behavior-preserving — but its preference center entry is hidden while excluded. Re-enable the list in ENABLED_LISTS or change the category.`,
    );
    return;
  }

  const knownLists = [...definedLists.keys()];
  throw new Error(
    `${owner} has category "${category}", which is neither a reserved built-in category (${[
      ...RESERVED_LIST_IDS,
    ].join(", ")}) nor a defined email list (${
      knownLists.length ? knownLists.join(", ") : "none"
    }). A category is its email-preferences list key, so it MUST match a list id (defineList) or a reserved built-in — otherwise an unknown/typo'd category silently defaults to opt-in and un-gates suppression/consent. Fix the category or define the list.`,
  );
}

/**
 * Boot-validate every journey's `meta.category` through {@link validateListCategory}.
 */
export function validateJourneyCategories(opts: {
  journeys: readonly DefinedJourney[];
  listRegistry: ListRegistry;
  definedLists: Map<string, boolean>;
  logger: Logger;
}): void {
  const { journeys, listRegistry, definedLists, logger } = opts;
  for (const journey of journeys) {
    const category = journey.meta.category;
    if (!category) continue;
    validateListCategory({
      owner: `Journey "${journey.meta.id}"`,
      category,
      listRegistry,
      definedLists,
      logger,
    });
  }
}

/**
 * Boot-validate every journey's `meta.goal` against the conversion registry —
 * fail CLOSED so a typo'd goal id never silently produces a 0% impact readout.
 */
export function validateJourneyGoals(opts: {
  journeys: readonly DefinedJourney[];
  conversionRegistry: ConversionRegistry;
}): void {
  const { journeys, conversionRegistry } = opts;
  for (const journey of journeys) {
    const goal = journey.meta.goal;
    if (!goal) continue;
    if (!conversionRegistry.has(goal)) {
      const known = conversionRegistry
        .getAll()
        .map((def) => def.meta.id)
        .join(", ");
      throw new Error(
        `Journey "${journey.meta.id}" has goal "${goal}", which matches no registered conversion definition (known: ${known || "none"}). ` +
          `A goal must be a defineConversion id passed to createHogsendClient({ conversions }) — or the built-in "revenue" conversion when it is seeded.` +
          (goal === "revenue"
            ? ` Remove HOGSEND_DEFAULT_REVENUE_CONVERSION=false or author an id: "revenue" definition if you meant the built-in.`
            : ""),
      );
    }
  }
}

/**
 * Warn at boot on any `match`-auth contact source whose secret env var is empty
 * (otherwise its webhook accepts unauthenticated contact writes).
 */
export function validateContactSourceSecrets(opts: {
  contactSources: readonly DefinedContactSource[];
  env: typeof engineEnv;
  logger: Logger;
}): void {
  const { contactSources, env, logger } = opts;
  for (const src of contactSources) {
    if (src.auth.type !== "match") continue;
    const secret =
      (env[src.auth.envKey as keyof typeof env] as string | undefined) ??
      process.env[src.auth.envKey];
    if (!secret) {
      logger.warn(
        `Contact source "${src.meta.id}" has no secret set (env ${src.auth.envKey}) — ` +
          "its webhook currently accepts UNAUTHENTICATED contact writes. Set the secret.",
      );
    }
  }
}
