import type { EmailProvider } from "@hogsend/core";
import { IdRegistry } from "./id-registry.js";

/**
 * Container-held registry of email providers, keyed by `provider.meta.id`
 * (falling back to `"resend"` for pre-`meta` providers). Last-writer-wins.
 */
export class EmailProviderRegistry extends IdRegistry<EmailProvider> {
  constructor(providers: EmailProvider[] = []) {
    super((provider) => provider.meta?.id ?? "resend", providers);
  }
}
