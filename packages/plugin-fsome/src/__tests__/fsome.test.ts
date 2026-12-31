import { describe, expect, it } from "vitest";
import { createFsomeProvider } from "../index.js";

const API_KEY = "fsome-test-secret-key-XYZZY";

// Synthetic values in the shape of the published API examples.
const CONTACT = {
  id: 2001,
  name: "Avery van Quinn",
  job_title: "Chief Revenue Officer",
  level: "C-level",
  department: "Sales",
  email: "avery.quinn@acme-rockets.test",
  mobile: null,
  location: "Austin, Texas, United States",
  linkedin_url: "linkedin.com/in/avery-quinn-example",
  company_name: "Acme Rockets",
  company_website: "https://www.acme-rockets.test/about",
  object: "contact",
  matched_by: "email",
  found: true,
};

const COMPANY = {
  id: 1001,
  name: "Acme Rockets",
  website: "https://www.acme-rockets.test",
  headquarters: "Austin, Texas, United States",
  country: "United States",
  industry: null,
  employees: "51-100",
  revenue_range: "$10M-$50M",
  linkedin_url: "linkedin.com/company/acme-rockets",
  object: "company",
  found: true,
};

function harness(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const provider = createFsomeProvider({
    apiKey: API_KEY,
    baseUrl: "https://fsome.test/",
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch,
  });
  const sent = () => JSON.parse(String(calls[0]?.init.body));
  return { provider, calls, sent };
}

describe("createFsomeProvider", () => {
  it("declares its id and what it can look up", () => {
    const { provider } = harness({});
    expect(provider.meta.id).toBe("fsome");
    expect(provider.capabilities).toEqual({
      personLookup: true,
      companyLookup: true,
    });
  });

  it("looks a person up by email and normalizes the answer", async () => {
    const { provider, calls, sent } = harness(CONTACT);
    const result = await provider.enrichPerson({
      email: "avery.quinn@acme-rockets.test",
      firstName: "Avery",
    });
    expect(calls[0]?.url).toBe("https://fsome.test/api/v2/contacts/enrich");
    expect(new Headers(calls[0]?.init.headers).get("authorization")).toBe(
      `Bearer ${API_KEY}`,
    );
    expect(sent()).toEqual({
      email: "avery.quinn@acme-rockets.test",
      allow_empty: true,
    });
    expect(result).toEqual({
      found: true,
      person: {
        firstName: "Avery",
        lastName: "van Quinn",
        title: "Chief Revenue Officer",
        seniority: "c_suite",
        department: "Sales",
        linkedinUrl: "https://linkedin.com/in/avery-quinn-example",
        city: "Austin",
        country: "United States",
      },
      company: { name: "Acme Rockets", domain: "acme-rockets.test" },
      raw: CONTACT,
    });
  });

  it("uses name and domain when there is no email", async () => {
    const { provider, sent } = harness(CONTACT);
    await provider.enrichPerson({
      firstName: "Avery",
      lastName: "van Quinn",
      domain: "acme-rockets.test",
    });
    expect(sent()).toEqual({
      name: "Avery van Quinn",
      domain: "acme-rockets.test",
      allow_empty: true,
    });
  });

  it("makes no request when there is nothing to match on", async () => {
    const { provider, calls } = harness(CONTACT);
    expect(
      await provider.enrichPerson({ firstName: "Avery", company: "Acme" }),
    ).toEqual({ found: false, raw: null });
    expect(calls).toHaveLength(0);
  });

  it("looks a company up and turns ranges into their low end", async () => {
    const { provider, calls, sent } = harness(COMPANY);
    const result = await provider.enrichCompany?.("acme-rockets.test");
    expect(calls[0]?.url).toBe("https://fsome.test/api/v2/companies/enrich");
    expect(sent()).toEqual({ domain: "acme-rockets.test", allow_empty: true });
    expect(result?.company).toEqual({
      name: "Acme Rockets",
      domain: "acme-rockets.test",
      employeeCount: 51,
      estimatedRevenue: 10_000_000,
      city: "Austin",
      country: "United States",
      linkedinUrl: "https://linkedin.com/company/acme-rockets",
    });
  });

  it.each([
    ["10,001+", 10_001],
    ["1-10", 1],
    ["<$1M", undefined],
    [null, undefined],
  ])("reads the range %s", async (employees, expected) => {
    const { provider } = harness({ ...COMPANY, employees });
    const result = await provider.enrichCompany?.("acme-rockets.test");
    expect(result?.company?.employeeCount).toBe(expected);
  });

  it("treats no match as an answer", async () => {
    const { provider } = harness({ found: false });
    expect(await provider.enrichPerson({ email: "x@y.test" })).toEqual({
      found: false,
      raw: { found: false },
    });
    expect(await provider.enrichCompany?.("y.test")).toEqual({
      found: false,
      raw: { found: false },
    });
  });

  it("throws with the status and without the key", async () => {
    const { provider } = harness({ detail: `bad ${API_KEY}` }, 401);
    const error = await provider
      .enrichPerson({ email: "x@y.test" })
      .catch((e: Error) => e);
    expect(String(error)).toContain("401");
    expect(String(error)).not.toContain(API_KEY);
  });
});
