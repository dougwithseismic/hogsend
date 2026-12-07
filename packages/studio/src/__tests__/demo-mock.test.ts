import { describe, expect, it } from "vitest";
import type {
  ApiKey,
  BucketListItem,
  EmailDetail,
  EventListItem,
  Flag,
  ImpactOverview,
  JourneyDetail,
  JourneyGraphResponse,
  JourneyImpact,
  JourneyListItem,
  MintedStreamKey,
  OverviewMetrics,
  PortfolioOverview,
  StreamItem,
  TemplatePreview,
} from "../lib/admin-api";
import { handleDemoRequest } from "../lib/demo-mock";

describe("Forgeline static demo mock adapter", () => {
  it("returns overview, readiness, and domain status without a backend", async () => {
    const auth = await handleDemoRequest<{ needsSetup: boolean }>(
      "GET",
      "/v1/auth/status",
    );
    expect(auth.needsSetup).toBe(false);

    const overview = await handleDemoRequest<OverviewMetrics>(
      "GET",
      "/v1/admin/metrics/overview",
    );
    expect(overview.totalContacts).toBeGreaterThan(1000);
    expect(overview.activeJourneys).toBeGreaterThan(0);
    expect(overview.bounceRate30d).toBeLessThan(0.05);
  });

  it("returns causal holdout lift and global control metrics", async () => {
    const impact = await handleDemoRequest<ImpactOverview>(
      "GET",
      "/v1/admin/impact/overview",
      { days: 90 },
    );
    expect(impact.globalControl.state).toBe("computed");
    expect(impact.journeys.length).toBeGreaterThanOrEqual(3);
    expect(impact.journeys[0]?.lift?.causal).toBe(true);

    const detail = await handleDemoRequest<JourneyImpact>(
      "GET",
      "/v1/admin/journeys/activation-welcome/impact",
    );
    expect(detail.overall.causal).toBe(true);
    expect(detail.variants[0]?.arms).toHaveLength(2);
  });

  it("supports stateful journey toggle, graph read, and detail read", async () => {
    const list = await handleDemoRequest<{ journeys: JourneyListItem[] }>(
      "GET",
      "/v1/admin/journeys",
    );
    const target = list.journeys[0]!;
    const initial = target.enabled;

    const toggled = await handleDemoRequest<{
      journey: { id: string; enabled: boolean };
    }>("PUT", `/v1/admin/journeys/${target.id}`, undefined, {
      enabled: !initial,
    });
    expect(toggled.journey.enabled).toBe(!initial);

    // Restore original state so tests remain order-independent
    await handleDemoRequest(
      "PUT",
      `/v1/admin/journeys/${target.id}`,
      undefined,
      {
        enabled: initial,
      },
    );

    const graph = await handleDemoRequest<JourneyGraphResponse>(
      "GET",
      `/v1/admin/journeys/${target.id}/graph`,
    );
    expect(graph.graph.nodes.length).toBeGreaterThan(3);
    expect(graph.graph.edges.length).toBeGreaterThan(3);

    const detail = await handleDemoRequest<{ journey: JourneyDetail }>(
      "GET",
      `/v1/admin/journeys/${target.id}`,
    );
    expect(detail.journey.id).toBe(target.id);
  });

  it("supports bucket toggle, template HTML preview, email detail, and live event ingest", async () => {
    const buckets = await handleDemoRequest<{ buckets: BucketListItem[] }>(
      "GET",
      "/v1/admin/buckets",
    );
    expect(buckets.buckets.length).toBeGreaterThanOrEqual(3);

    const preview = await handleDemoRequest<TemplatePreview>(
      "GET",
      "/v1/admin/templates/activation-quickstart/preview",
    );
    expect(preview.html).toContain("<!doctype html>");
    expect(preview.key).toBe("activation-quickstart");

    const emailDetail = await handleDemoRequest<EmailDetail>(
      "GET",
      "/v1/admin/emails/eml_01",
    );
    expect(emailDetail.email.id).toBe("eml_01");
    expect(emailDetail.events.length).toBeGreaterThan(0);

    const ingest = await handleDemoRequest<{ stored: boolean }>(
      "POST",
      "/v1/admin/events",
      undefined,
      {
        event: "demo.clicked",
        userId: "usr_maya_01",
        properties: { ok: true },
      },
    );
    expect(ingest.stored).toBe(true);

    const events = await handleDemoRequest<{ events: EventListItem[] }>(
      "GET",
      "/v1/admin/events",
    );
    expect(events.events[0]?.event).toBe("demo.clicked");
  });

  it("supports creating/revoking API keys and toggling flags in memory", async () => {
    const created = await handleDemoRequest<ApiKey & { key: string }>(
      "POST",
      "/v1/admin/api-keys",
      undefined,
      { name: "Test key", scopes: ["read"] },
    );
    expect(created.key).toContain("hsk_demo_");

    const revoked = await handleDemoRequest<{ revoked: boolean }>(
      "DELETE",
      `/v1/admin/api-keys/${created.id}`,
    );
    expect(revoked.revoked).toBe(true);

    const flags = await handleDemoRequest<{ flags: Flag[] }>(
      "GET",
      "/v1/admin/flags",
    );
    expect(flags.flags.length).toBeGreaterThanOrEqual(2);
  });

  it("supports multi-app streams portfolio overview, CRUD, key minting, and event filtering", async () => {
    const overview = await handleDemoRequest<PortfolioOverview>(
      "GET",
      "/v1/admin/streams/overview",
    );
    expect(overview.totals.streams).toBeGreaterThanOrEqual(4);
    expect(overview.streams.length).toBeGreaterThanOrEqual(4);

    const created = await handleDemoRequest<{ stream: StreamItem }>(
      "POST",
      "/v1/admin/streams",
      undefined,
      {
        name: "Mobile Companion",
        slug: "mobile-companion",
        kind: "mobile",
        origins: ["https://m.forgeline.dev"],
        color: "#06b6d4",
      },
    );
    expect(created.stream.slug).toBe("mobile-companion");

    const minted = await handleDemoRequest<MintedStreamKey>(
      "POST",
      `/v1/admin/streams/${created.stream.id}/key`,
      undefined,
      { publishable: true },
    );
    expect(minted.key).toContain("pk_live_");
    expect(minted.streamId).toBe(created.stream.id);

    const archived = await handleDemoRequest<{ archived: boolean }>(
      "DELETE",
      `/v1/admin/streams/${created.stream.id}`,
    );
    expect(archived.archived).toBe(true);
  });
});
