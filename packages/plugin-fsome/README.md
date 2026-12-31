# @hogsend/plugin-fsome

FSOME `EnrichmentProvider` for Hogsend. It looks people up by work email (or by
name and company domain) and companies by domain, and normalizes the answer into
`EnrichmentResult`. Caching, TTL, budget cap and ledger stay in the engine's
`refineContact()` pipeline.

## Usage

```ts
import { createFsomeProvider } from "@hogsend/plugin-fsome";

const provider = createFsomeProvider({
  apiKey: process.env.FSOME_API_KEY!,
  // baseUrl?: string: override the API origin (tests/proxies)
  // fetch?: typeof fetch: inject fetch (tests run offline)
});
```

Register it with your other enrichment providers and select it with
`ENRICHMENT_PROVIDER=fsome`. Create a key with the `enrich` scope at
[fsome.com](https://fsome.com); the API is described at
[fsome.com/api-docs](https://fsome.com/api-docs).

## Normalization notes

- FSOME gives company size and revenue as ranges. `employeeCount` and
  `estimatedRevenue` are the low end (`"51-100"` → `51`), so a `gte` condition
  never passes on a guess. The range itself is in `raw`.
- A person lookup fills only the company's name and domain. Size, revenue and
  location come from `enrichCompany(domain)`.
- A query with no email and no full name + domain returns `found: false`
  without a request.
- Missing fields are omitted, never emitted as `null`.
- A non-2xx response throws with the HTTP status; the key never appears in it.
