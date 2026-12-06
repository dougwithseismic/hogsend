import type { AccountLinkProvider } from "@hogsend/core";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of account-link providers, keyed by `provider.meta.id`.
 * Requires a non-empty `meta.id` (throws TypeError otherwise). Last-writer-wins.
 */
export class AccountLinkProviderRegistry extends IdRegistry<AccountLinkProvider> {
  constructor(providers: AccountLinkProvider[] = []) {
    super((provider) => {
      const id = provider.meta?.id;
      if (!id) {
        throw new TypeError(
          "account link provider has no meta.id — the id keys the registry " +
            "and is the `:provider` route segment, so it is required " +
            "(author providers with defineAccountLink, which enforces it)",
        );
      }
      return id;
    }, providers);
  }
}
