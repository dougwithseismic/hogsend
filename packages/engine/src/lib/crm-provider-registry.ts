import type { CrmProvider } from "@hogsend/core";
import { EVENTS_DEAL_PROVIDER } from "./crm-deals.js";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of CRM providers, keyed by `provider.meta.id`.
 * Rejects the reserved `EVENTS_DEAL_PROVIDER` id used for funnel-minted deals.
 */
export class CrmProviderRegistry extends IdRegistry<CrmProvider> {
  constructor(providers: CrmProvider[] = []) {
    super((provider) => {
      if (provider.meta.id === EVENTS_DEAL_PROVIDER) {
        throw new Error(
          `CRM provider id "${EVENTS_DEAL_PROVIDER}" is reserved for deals minted by funnel event triggers`,
        );
      }
      return provider.meta.id;
    }, providers);
  }
}
