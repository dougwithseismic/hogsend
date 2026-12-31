import {
  defineEnrichmentProvider,
  type EnrichedCompany,
  type EnrichedPerson,
  type EnrichmentProvider,
  type EnrichmentQuery,
  type EnrichmentResult,
} from "@hogsend/core";

/**
 * FSOME `EnrichmentProvider`: query, normalize, nothing else. Caching, TTL,
 * budget cap and ledger live in the engine's `refineContact()` pipeline.
 *
 * ```
 * POST https://fsome.com/api/v2/contacts/enrich   { email } or { name, domain }
 * POST https://fsome.com/api/v2/companies/enrich  { domain }
 * Authorization: Bearer <key>
 * ```
 *
 * `allow_empty` makes "no match" a 200 with `found: false`, so a 404 stays an
 * error. FSOME gives company size and revenue as ranges; see {@link floorOf}.
 */

export interface FsomeProviderConfig {
  /** FSOME API key with the `enrich` scope. */
  apiKey: string;
  /** Override the API origin (tests). Default `https://fsome.com`. */
  baseUrl?: string;
  /** Override fetch (tests). */
  fetch?: typeof fetch;
}

type Json = Record<string, unknown>;

const DEFAULT_BASE_URL = "https://fsome.com";
const UNITS: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
const SENIORITY: Record<string, string> = {
  "board members": "board",
  "c-level": "c_suite",
};

/** Non-empty string, else undefined (so `compact` omits the key entirely). */
function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

/** Drop undefined-valued keys: a written null would delete a good trait. */
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as T;
}

/**
 * The low end of a range as a number: "51-100" → 51, "$10M-$50M" → 10000000,
 * "10,001+" → 10001. The low end is the only figure the range guarantees, so a
 * `gte` condition never passes on a guess. "<$1M" has no low end → omitted.
 */
function floorOf(range: unknown): number | undefined {
  const m = /^\$?([\d.,]+)\s*([KMB])?/i.exec(str(range) ?? "");
  if (!m) return undefined;
  const n = Number(m[1]?.replaceAll(",", ""));
  return Number.isFinite(n)
    ? n * (UNITS[m[2]?.toUpperCase() ?? ""] ?? 1)
    : undefined;
}

/** "https://www.acme.com/about" → "acme.com": the engine keys on this value. */
function domainOf(website: unknown): string | undefined {
  return str(website)
    ?.toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
}

/** "Austin, Texas, United States" → city and country; one part alone is ambiguous. */
function placeOf(location: unknown): { city?: string; country?: string } {
  const parts = (str(location) ?? "").split(",").map((p) => p.trim());
  return parts.length < 2 ? {} : { city: parts[0], country: parts.at(-1) };
}

/** FSOME stores profile links without a scheme. */
function url(v: unknown): string | undefined {
  const s = str(v);
  return s && !/^https?:\/\//i.test(s) ? `https://${s}` : s;
}

function mapPerson(c: Json): EnrichedPerson {
  const [first, ...rest] = (str(c.name) ?? "").split(/\s+/);
  const level = str(c.level)?.toLowerCase();
  return compact({
    firstName: str(first),
    lastName: str(rest.join(" ")),
    title: str(c.job_title),
    seniority: level && (SENIORITY[level] ?? level.replace(/[\s-]+/g, "_")),
    department: str(c.department),
    linkedinUrl: url(c.linkedin_url),
    ...placeOf(c.location),
  });
}

function mapCompany(c: Json): EnrichedCompany {
  const place = placeOf(c.headquarters);
  return compact({
    name: str(c.name),
    domain: domainOf(c.website),
    industry: str(c.industry),
    employeeCount: floorOf(c.employees),
    estimatedRevenue: floorOf(c.revenue_range),
    city: place.city,
    country: str(c.country) ?? place.country,
    linkedinUrl: url(c.linkedin_url),
  });
}

/** Build the FSOME `EnrichmentProvider`. `fetch` is injectable for tests. */
export function createFsomeProvider(
  config: FsomeProviderConfig,
): EnrichmentProvider {
  const base = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = config.fetch ?? fetch;

  async function enrich(table: string, body: Json): Promise<Json> {
    const path = `/api/v2/${table}/enrich`;
    const res = await fetchImpl(`${base}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-FSOME-Client": "hogsend",
      },
      body: JSON.stringify({ ...body, allow_empty: true }),
    });
    // Status only: no response body and never the key.
    if (!res.ok) {
      throw new Error(`FSOME POST ${path} failed with status ${res.status}`);
    }
    return (await res.json()) as Json;
  }

  return defineEnrichmentProvider({
    meta: {
      id: "fsome",
      name: "FSOME",
      description:
        "FSOME person + company enrichment, normalized to the vendor-neutral EnrichmentResult.",
    },
    capabilities: { personLookup: true, companyLookup: true },

    async enrichPerson(query: EnrichmentQuery): Promise<EnrichmentResult> {
      const name = [query.firstName, query.lastName].filter(Boolean).join(" ");
      const match = query.email
        ? { email: query.email }
        : query.firstName && query.lastName && query.domain
          ? { name, domain: query.domain }
          : undefined;
      // Nothing FSOME can match on: answer without a request.
      if (!match) return { found: false, raw: null };

      const raw = await enrich("contacts", match);
      if (raw.found !== true) return { found: false, raw };
      const company = compact({
        name: str(raw.company_name),
        domain: domainOf(raw.company_website),
      });
      return {
        found: true,
        person: mapPerson(raw),
        ...(Object.keys(company).length > 0 ? { company } : {}),
        raw,
      };
    },

    async enrichCompany(domain: string): Promise<EnrichmentResult> {
      const raw = await enrich("companies", { domain });
      return raw.found === true
        ? { found: true, company: mapCompany(raw), raw }
        : { found: false, raw };
    },
  });
}
