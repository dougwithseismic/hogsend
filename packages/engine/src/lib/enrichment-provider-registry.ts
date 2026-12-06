import type { EnrichmentProvider } from "@hogsend/core";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of enrichment providers, keyed by `provider.meta.id`.
 * Last-writer-wins so consumer-supplied providers override env presets.
 */
export class EnrichmentProviderRegistry extends IdRegistry<EnrichmentProvider> {
  constructor(providers: EnrichmentProvider[] = []) {
    super((provider) => provider.meta.id, providers);
  }
}
