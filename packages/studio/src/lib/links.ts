/**
 * External documentation links surfaced in Studio (onboarding card, empty
 * states, sidebar). Centralized here so they're trivial to update if the docs
 * site reorganizes. Paths target hogsend.com — adjust in one place.
 */
const DOCS = "https://hogsend.com";

export const links = {
  docs: `${DOCS}/docs`,
  quickstart: `${DOCS}/docs/getting-started`,
  recipes: `${DOCS}/docs/recipes`,
  journeys: `${DOCS}/docs/guides/journeys`,
  buckets: `${DOCS}/docs/guides/buckets`,
  events: `${DOCS}/docs/guides/events`,
  templates: `${DOCS}/docs/guides/email`,
  impact: `${DOCS}/docs/conversions/impact`,
} as const;
