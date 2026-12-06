import type { AnalyticsProvider } from "@hogsend/core";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of analytics providers, keyed by `provider.meta.id`.
 * Last-writer-wins so consumer-supplied providers override env presets.
 */
export class AnalyticsProviderRegistry extends IdRegistry<AnalyticsProvider> {
  constructor(providers: AnalyticsProvider[] = []) {
    super((provider) => provider.meta.id, providers);
  }
}
