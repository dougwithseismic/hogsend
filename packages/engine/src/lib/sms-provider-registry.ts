import type { SmsProvider } from "@hogsend/core";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of SMS providers, keyed by `provider.meta.id`.
 * Last-writer-wins so consumer-supplied providers override env presets.
 */
export class SmsProviderRegistry extends IdRegistry<SmsProvider> {
  constructor(providers: SmsProvider[] = []) {
    super((provider) => provider.meta.id, providers);
  }
}
