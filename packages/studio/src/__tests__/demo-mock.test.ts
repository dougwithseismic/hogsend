import { describe, expect, it } from "vitest";
import type {
  AdminGroup,
  AdminGroupDetail,
  AdminGroupMembership,
  AlertHistoryEntry,
  AlertRule,
  ApiKey,
  BlueprintValidationReport,
  BucketListItem,
  Campaign,
  Contact,
  ContactImportJob,
  ContactImportResponse,
  CreateCampaignResponse,
  CreatedWebhookEndpoint,
  DeliverabilityReport,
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
  RotatedApiKey,
  RotatedWebhookSecret,
  SegmentMembersResponse,
  SerializedBlueprint,
  StreamItem,
  StudioSegment,
  Suppression,
  SuppressionImportResponse,
  TemplateCatalogEntry,
  TemplateDetail,
  TemplatePreview,
  WebhookEndpoint,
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

  it("supports stateful Contacts create, update, merge, and delete", async () => {
    const first = await handleDemoRequest<{ contact: Contact }>(
      "POST",
      "/v1/admin/contacts",
      undefined,
      {
        email: "newbie@example.com",
        externalId: "usr_newbie_1",
        properties: { plan: "starter", seatCount: 3, vip: false },
      },
    );
    expect(first.contact.email).toBe("newbie@example.com");
    expect(first.contact.properties).toEqual({
      plan: "starter",
      seatCount: 3,
      vip: false,
    });

    const updated = await handleDemoRequest<{ contact: Contact }>(
      "PATCH",
      `/v1/admin/contacts/${first.contact.id}`,
      undefined,
      {
        email: "newbie-pro@example.com",
        properties: { plan: "pro", vip: true, seatCount: null },
      },
    );
    expect(updated.contact.email).toBe("newbie-pro@example.com");
    expect(updated.contact.properties).toEqual({ plan: "pro", vip: true });

    const duplicate = await handleDemoRequest<{ contact: Contact }>(
      "POST",
      "/v1/admin/contacts",
      undefined,
      {
        email: "dup@example.com",
        properties: { source: "import", plan: "free" },
      },
    );

    const merged = await handleDemoRequest<{
      contact: Contact;
      merged: boolean;
    }>("POST", "/v1/admin/identity/merge", undefined, {
      primaryContactId: first.contact.id,
      duplicateContactId: duplicate.contact.id,
    });
    expect(merged.merged).toBe(true);
    expect(merged.contact.id).toBe(first.contact.id);
    // Primary wins on conflict ("pro"), duplicate fills missing ("source")
    expect(merged.contact.properties).toEqual({
      plan: "pro",
      vip: true,
      source: "import",
    });

    const listedAfterMerge = await handleDemoRequest<{ contacts: Contact[] }>(
      "GET",
      "/v1/admin/contacts",
    );
    expect(
      listedAfterMerge.contacts.some((c) => c.id === duplicate.contact.id),
    ).toBe(false);

    const deleted = await handleDemoRequest<{ deleted: boolean }>(
      "DELETE",
      `/v1/admin/contacts/${first.contact.id}`,
    );
    expect(deleted.deleted).toBe(true);
  });

  it("supports stateful Groups create, update, add/remove member, and delete", async () => {
    const created = await handleDemoRequest<{ group: AdminGroup }>(
      "POST",
      "/v1/admin/groups",
      undefined,
      {
        groupType: "workspace",
        groupKey: "acme-ws",
        displayName: "Acme Workspace",
        properties: { tier: "growth", seats: 10 },
      },
    );
    expect(created.group.groupType).toBe("workspace");
    expect(created.group.groupKey).toBe("acme-ws");
    expect(created.group.displayName).toBe("Acme Workspace");

    const updated = await handleDemoRequest<{ group: AdminGroup }>(
      "PATCH",
      "/v1/admin/groups/workspace/acme-ws",
      undefined,
      {
        displayName: "Acme Global",
        properties: { tier: "enterprise", region: "us" },
        replaceProperties: true,
      },
    );
    expect(updated.group.displayName).toBe("Acme Global");
    expect(updated.group.properties).toEqual({
      tier: "enterprise",
      region: "us",
    });

    const added = await handleDemoRequest<{
      membership: AdminGroupMembership;
      created: boolean;
    }>("POST", "/v1/admin/groups/workspace/acme-ws/members", undefined, {
      contactId: "cnt_01",
      role: "admin",
    });
    expect(added.created).toBe(true);
    expect(added.membership.role).toBe("admin");

    const detail = await handleDemoRequest<{ group: AdminGroupDetail }>(
      "GET",
      "/v1/admin/groups/workspace/acme-ws",
    );
    expect(detail.group.memberCount).toBe(1);
    expect(detail.group.recentMembers[0]?.contactId).toBe("cnt_01");

    const removed = await handleDemoRequest<{ removed: boolean }>(
      "DELETE",
      "/v1/admin/groups/workspace/acme-ws/members/cnt_01",
    );
    expect(removed.removed).toBe(true);

    const deleted = await handleDemoRequest<{ deleted: boolean }>(
      "DELETE",
      "/v1/admin/groups/workspace/acme-ws",
    );
    expect(deleted.deleted).toBe(true);
  });

  it("supports outbound webhooks CRUD, test fire, and signing secret rotation", async () => {
    const initial = await handleDemoRequest<{ endpoints: WebhookEndpoint[] }>(
      "GET",
      "/v1/admin/webhooks",
    );
    expect(initial.endpoints.length).toBeGreaterThanOrEqual(2);

    const created = await handleDemoRequest<CreatedWebhookEndpoint>(
      "POST",
      "/v1/admin/webhooks",
      undefined,
      {
        url: "https://hooks.example.com/events",
        description: "Test sink",
        eventTypes: ["email.delivered", "email.bounced"],
      },
    );
    expect(created.url).toBe("https://hooks.example.com/events");
    expect(created.status).toBe("enabled");
    expect(created.secret).toMatch(/^whsec_/);

    const patched = await handleDemoRequest<WebhookEndpoint>(
      "PATCH",
      `/v1/admin/webhooks/${created.id}`,
      undefined,
      { disabled: true, description: "Paused sink" },
    );
    expect(patched.status).toBe("disabled");
    expect(patched.description).toBe("Paused sink");

    const tested = await handleDemoRequest<{
      enqueued: boolean;
      eventType: string;
    }>("POST", `/v1/admin/webhooks/${created.id}/test`);
    expect(tested.enqueued).toBe(true);
    expect(tested.eventType).toBe("webhook.test");

    const rotated = await handleDemoRequest<RotatedWebhookSecret>(
      "POST",
      `/v1/admin/webhooks/${created.id}/rotate-secret`,
    );
    expect(rotated.id).toBe(created.id);
    expect(rotated.secret).toMatch(/^whsec_/);
    expect(rotated.secret).not.toBe(created.secret);

    const deleted = await handleDemoRequest<{ deleted: boolean }>(
      "DELETE",
      `/v1/admin/webhooks/${created.id}`,
    );
    expect(deleted.deleted).toBe(true);
  });

  it("supports alert rules CRUD and alert history filtering", async () => {
    const initial = await handleDemoRequest<{ rules: AlertRule[] }>(
      "GET",
      "/v1/admin/alerts/rules",
    );
    expect(initial.rules.length).toBeGreaterThanOrEqual(2);

    const created = await handleDemoRequest<{ rule: AlertRule }>(
      "POST",
      "/v1/admin/alerts/rules",
      undefined,
      {
        name: "Delivery drop alert",
        type: "delivery_issue",
        threshold: { minDeliveryRate: 0.92, windowMinutes: 30 },
        channel: "email",
        channelConfig: { to: "alerts@forgeline.dev" },
        cooldownMinutes: 45,
      },
    );
    expect(created.rule.name).toBe("Delivery drop alert");
    expect(created.rule.enabled).toBe(true);
    expect(created.rule.cooldownMinutes).toBe(45);

    const updated = await handleDemoRequest<{ rule: AlertRule }>(
      "PATCH",
      `/v1/admin/alerts/rules/${created.rule.id}`,
      undefined,
      { enabled: false, cooldownMinutes: 90 },
    );
    expect(updated.rule.enabled).toBe(false);
    expect(updated.rule.cooldownMinutes).toBe(90);

    const history = await handleDemoRequest<{
      history: AlertHistoryEntry[];
      total: number;
    }>("GET", "/v1/admin/alerts/history", { ruleId: "alr_02" });
    expect(history.history.length).toBeGreaterThanOrEqual(1);
    expect(history.history.every((h) => h.alertRuleId === "alr_02")).toBe(true);

    const deleted = await handleDemoRequest<{ deleted: boolean }>(
      "DELETE",
      `/v1/admin/alerts/rules/${created.rule.id}`,
    );
    expect(deleted.deleted).toBe(true);
  });

  it("supports single JSON and bulk CSV suppression imports", async () => {
    const jsonImport = await handleDemoRequest<SuppressionImportResponse>(
      "POST",
      "/v1/admin/suppressions/import",
      undefined,
      {
        format: "json",
        data: JSON.stringify([
          { email: "complained-user@example.com", reason: "complained" },
        ]),
      },
    );
    expect(jsonImport.jobId).toBeTruthy();

    const csvImport = await handleDemoRequest<SuppressionImportResponse>(
      "POST",
      "/v1/admin/suppressions/import",
      undefined,
      {
        format: "csv",
        data: "email,reason\ncsv-bounce@example.com,bounced\ncsv-unsub@example.com,unsubscribed",
        fileName: "suppressions.csv",
      },
    );
    expect(csvImport.jobId).toBeTruthy();

    const complained = await handleDemoRequest<{ suppressions: Suppression[] }>(
      "GET",
      "/v1/admin/suppressions",
      { type: "complained" },
    );
    expect(
      complained.suppressions.some(
        (s) => s.email === "complained-user@example.com",
      ),
    ).toBe(true);

    const bounced = await handleDemoRequest<{ suppressions: Suppression[] }>(
      "GET",
      "/v1/admin/suppressions",
      { type: "bounced" },
    );
    expect(
      bounced.suppressions.some((s) => s.email === "csv-bounce@example.com"),
    ).toBe(true);

    const unsub = await handleDemoRequest<{ suppressions: Suppression[] }>(
      "GET",
      "/v1/admin/suppressions",
      { type: "unsubscribed" },
    );
    expect(
      unsub.suppressions.some((s) => s.email === "csv-unsub@example.com"),
    ).toBe(true);
  });

  it("supports API key rotation with grace period and one-time replacement key", async () => {
    const created = await handleDemoRequest<ApiKey & { key: string }>(
      "POST",
      "/v1/admin/api-keys",
      undefined,
      { name: "Rotatable key", scopes: ["read", "journey-admin"] },
    );

    const rotated = await handleDemoRequest<RotatedApiKey>(
      "POST",
      `/v1/admin/api-keys/${created.id}/rotate`,
      undefined,
      { gracePeriodSeconds: 3600 },
    );
    expect(rotated.id).not.toBe(created.id);
    expect(rotated.name).toBe("Rotatable key");
    expect(rotated.scopes).toEqual(["read", "journey-admin"]);
    expect(rotated.key).toMatch(/^hsk_demo_/);
    expect(rotated.rotatedFrom.id).toBe(created.id);
    expect(rotated.rotatedFrom.expiresAt).toBeTruthy();

    const list = await handleDemoRequest<{ keys: ApiKey[] }>(
      "GET",
      "/v1/admin/api-keys",
    );
    const oldEntry = list.keys.find((k) => k.id === created.id);
    expect(oldEntry?.expiresAt).toBe(rotated.rotatedFrom.expiresAt);
  });

  it("supports Studio template CRUD, code template override + revert, and safe preview interpolation", async () => {
    const created = await handleDemoRequest<{ template: TemplateDetail }>(
      "POST",
      "/v1/admin/templates",
      undefined,
      {
        key: "studio-release-notes",
        name: "Studio Release Notes",
        subject: "Release notes for {{name}}",
        category: "product",
        bodyHtml: "<p>Hello {{name}}!</p>",
        exampleProps: { name: "Ada <Lead>" },
      },
    );
    expect(created.template.source).toBe("studio");

    const preview = await handleDemoRequest<TemplatePreview>(
      "GET",
      "/v1/admin/templates/studio-release-notes/preview",
    );
    expect(preview.subject).toBe("Release notes for Ada <Lead>");
    expect(preview.html).toContain("Hello Ada &lt;Lead&gt;!");
    expect(preview.text).toContain("Hello Ada");

    // Override an existing code template and then revert it
    const override = await handleDemoRequest<{ template: TemplateDetail }>(
      "POST",
      "/v1/admin/templates",
      undefined,
      {
        key: "activation-quickstart",
        name: "Activation Quickstart Override",
        subject: "Custom quickstart for {{name}}",
        category: "onboarding",
        bodyHtml: "<p>Overridden copy</p>",
      },
    );
    expect(override.template.source).toBe("override");

    const catalogWithOverride = await handleDemoRequest<{
      templates: TemplateCatalogEntry[];
    }>("GET", "/v1/admin/templates");
    expect(
      catalogWithOverride.templates.find(
        (t) => t.key === "activation-quickstart",
      )?.source,
    ).toBe("override");

    const reverted = await handleDemoRequest<{
      deleted: boolean;
      revertedToCode: boolean;
    }>("DELETE", "/v1/admin/templates/activation-quickstart");
    expect(reverted.deleted).toBe(true);
    expect(reverted.revertedToCode).toBe(true);

    // Clean up studio-only template
    const deleted = await handleDemoRequest<{
      deleted: boolean;
      revertedToCode: boolean;
    }>("DELETE", "/v1/admin/templates/studio-release-notes");
    expect(deleted.deleted).toBe(true);
    expect(deleted.revertedToCode).toBe(false);
  });

  it("supports Studio dynamic segments CRUD and live member preview", async () => {
    const initial = await handleDemoRequest<{ segments: StudioSegment[] }>(
      "GET",
      "/v1/admin/segments",
    );
    expect(initial.segments.length).toBeGreaterThanOrEqual(2);

    const created = await handleDemoRequest<{ segment: StudioSegment }>(
      "POST",
      "/v1/admin/segments",
      undefined,
      {
        id: "demo-pro-segment",
        name: "Demo Pro Segment",
        description: "Contacts on the pro plan",
        enabled: true,
        targeting: {
          type: "composite",
          operator: "and",
          conditions: [
            {
              type: "property",
              property: "plan",
              operator: "eq",
              value: "pro",
            },
          ],
        },
      },
    );
    expect(created.segment.id).toBe("demo-pro-segment");

    const members = await handleDemoRequest<SegmentMembersResponse>(
      "GET",
      "/v1/admin/segments/demo-pro-segment/members",
    );
    expect(members.segmentId).toBe("demo-pro-segment");
    expect(members.total).toBeGreaterThan(0);
    expect(members.members[0]?.properties.plan).toBe("pro");

    const updated = await handleDemoRequest<{ segment: StudioSegment }>(
      "PATCH",
      "/v1/admin/segments/demo-pro-segment",
      undefined,
      { enabled: false },
    );
    expect(updated.segment.enabled).toBe(false);

    const removed = await handleDemoRequest<{ deleted: boolean; id: string }>(
      "DELETE",
      "/v1/admin/segments/demo-pro-segment",
    );
    expect(removed.deleted).toBe(true);
  });

  it("supports creating immediate and scheduled campaigns in memory", async () => {
    const immediate = await handleDemoRequest<CreateCampaignResponse>(
      "POST",
      "/v1/admin/campaigns",
      undefined,
      {
        name: "Demo Launch Broadcast",
        list: "product-updates",
        template: "marketing-product-update",
        subject: "Launch announcement",
      },
    );
    expect(immediate.campaignId).toContain("cmp_");
    expect(immediate.status).toBe("queued");

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await handleDemoRequest<CreateCampaignResponse>(
      "POST",
      "/v1/admin/campaigns",
      undefined,
      {
        name: "Demo Scheduled VIP Blast",
        bucket: "power-users",
        template: "marketing-product-update",
        sendAt: futureIso,
      },
    );
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.scheduledAt).toBe(futureIso);

    const detail = await handleDemoRequest<Campaign>(
      "GET",
      `/v1/admin/campaigns/${scheduled.campaignId}`,
    );
    expect(detail.id).toBe(scheduled.campaignId);
    expect(detail.audienceKind).toBe("bucket");
    expect(detail.audienceId).toBe("power-users");

    const canceled = await handleDemoRequest<Campaign>(
      "POST",
      `/v1/admin/campaigns/${scheduled.campaignId}/cancel`,
    );
    expect(canceled.status).toBe("canceled");
  });

  it("supports validating, creating, updating, and promoting journey blueprints in memory", async () => {
    const validGraph = {
      journeyId: "demo-trial-drip",
      nodes: [
        {
          id: "start",
          type: "start" as const,
          title: "Trigger",
          subtitle: "user.signed_up",
        },
        {
          id: "step_1",
          type: "send" as const,
          title: "Send welcome",
          meta: { template: "activation-quickstart" },
        },
        {
          id: "step_2",
          type: "sleep" as const,
          title: "Wait 24h",
          meta: { duration: { hours: 24 } },
        },
        { id: "end", type: "end-completed" as const, title: "Completed" },
      ],
      edges: [
        {
          id: "e0",
          source: "start",
          target: "step_1",
          kind: "default" as const,
        },
        {
          id: "e1",
          source: "step_1",
          target: "step_2",
          kind: "default" as const,
        },
        { id: "e2", source: "step_2", target: "end", kind: "default" as const },
      ],
    };

    const validReport = await handleDemoRequest<BlueprintValidationReport>(
      "POST",
      "/v1/admin/blueprints/validate",
      undefined,
      { graph: validGraph },
    );
    expect(validReport.valid).toBe(true);
    expect(validReport.issues).toEqual([]);

    const invalidReport = await handleDemoRequest<BlueprintValidationReport>(
      "POST",
      "/v1/admin/blueprints/validate",
      undefined,
      {
        graph: {
          ...validGraph,
          nodes: [
            validGraph.nodes[0],
            {
              id: "step_bad",
              type: "send",
              title: "Unknown tpl",
              meta: { template: "does-not-exist" },
            },
          ],
          edges: [{ id: "e0", source: "start", target: "step_bad" }],
        },
      },
    );
    expect(invalidReport.valid).toBe(false);
    expect(invalidReport.issues[0]?.code).toBe("unknown_template");

    const created = await handleDemoRequest<{ blueprint: SerializedBlueprint }>(
      "POST",
      "/v1/admin/blueprints",
      undefined,
      {
        name: "Demo Trial Drip",
        description: "Created from unit test",
        status: "draft",
        triggerEvent: "user.signed_up",
        entryLimit: "once",
        suppress: { hours: 24 },
        graph: validGraph,
        source: "studio",
      },
    );
    expect(created.blueprint.id).toBe("demo-trial-drip");
    expect(created.blueprint.status).toBe("draft");
    expect(created.blueprint.version).toBe(1);

    const updated = await handleDemoRequest<{ blueprint: SerializedBlueprint }>(
      "PATCH",
      `/v1/admin/blueprints/${created.blueprint.id}`,
      undefined,
      {
        name: "Demo Trial Drip v2",
        graph: validGraph,
      },
    );
    expect(updated.blueprint.name).toBe("Demo Trial Drip v2");
    expect(updated.blueprint.version).toBe(2);

    const graphRes = await handleDemoRequest<JourneyGraphResponse>(
      "GET",
      `/v1/admin/blueprints/${created.blueprint.id}/graph`,
    );
    expect(graphRes.graph.journeyId).toBe("demo-trial-drip");
    expect(graphRes.graph.nodes).toHaveLength(4);

    const promoted = await handleDemoRequest<{
      blueprint: SerializedBlueprint;
    }>(
      "POST",
      `/v1/admin/blueprints/${created.blueprint.id}/promote`,
      undefined,
      { journeyId: "demo-trial-drip" },
    );
    expect(promoted.blueprint.status).toBe("disabled");
    expect(promoted.blueprint.promotedToJourneyId).toBe("demo-trial-drip");
  });

  it("returns realistic 30d and 7d deliverability metrics with Gmail/Yahoo thresholds", async () => {
    const report30 = await handleDemoRequest<DeliverabilityReport>(
      "GET",
      "/v1/admin/metrics/deliverability",
      { days: 30 },
    );
    expect(report30.windowDays).toBe(30);
    expect(report30.summary.status).toBe("healthy");
    expect(report30.summary.bounceRate).toBeLessThan(0.02);
    expect(report30.summary.complaintRate).toBeLessThan(0.001);
    expect(report30.thresholds).toEqual({
      complaintTarget: 0.001,
      complaintCeiling: 0.003,
      bounceWarning: 0.02,
      bounceCritical: 0.05,
      minSampleSize: 10,
    });
    expect(report30.daily).toHaveLength(30);
    expect(report30.templates.length).toBeGreaterThanOrEqual(4);

    const report7 = await handleDemoRequest<DeliverabilityReport>(
      "GET",
      "/v1/admin/metrics/deliverability",
      { days: 7 },
    );
    expect(report7.windowDays).toBe(7);
    expect(report7.daily).toHaveLength(7);
  });

  it("supports stateful CSV and JSON contact bulk imports and job status polling", async () => {
    const csvRes = await handleDemoRequest<ContactImportResponse>(
      "POST",
      "/v1/admin/contacts/import",
      undefined,
      {
        format: "csv",
        data: "email,externalId,plan,company\ncsv-ada@example.com,usr_csv_ada,pro,Analytical Engines\ncsv-grace@example.com,usr_csv_grace,enterprise,Compiler Labs",
        fileName: "contacts.csv",
      },
    );
    expect(csvRes.jobId).toBeTruthy();

    const csvJob = await handleDemoRequest<ContactImportJob>(
      "GET",
      `/v1/admin/contacts/import/${csvRes.jobId}`,
    );
    expect(csvJob.status).toBe("completed");
    expect(csvJob.totalRows).toBe(2);
    expect(csvJob.processedRows).toBe(2);
    expect(csvJob.failedRows).toBe(0);

    const jsonRes = await handleDemoRequest<ContactImportResponse>(
      "POST",
      "/v1/admin/contacts/import",
      undefined,
      {
        format: "json",
        data: JSON.stringify([
          {
            email: "json-alan@example.com",
            externalId: "usr_json_alan",
            properties: { plan: "scale" },
          },
          {
            email: "csv-ada@example.com",
            properties: { tier: "vip" },
          },
        ]),
      },
    );
    const jsonJob = await handleDemoRequest<ContactImportJob>(
      "GET",
      `/v1/admin/contacts/import/${jsonRes.jobId}`,
    );
    expect(jsonJob.status).toBe("completed");
    expect(jsonJob.processedRows).toBe(2);

    const contactsList = await handleDemoRequest<{ contacts: Contact[] }>(
      "GET",
      "/v1/admin/contacts",
    );
    const ada = contactsList.contacts.find(
      (c) => c.email === "csv-ada@example.com",
    );
    expect(ada?.externalId).toBe("usr_csv_ada");
    expect(ada?.properties).toMatchObject({
      plan: "pro",
      company: "Analytical Engines",
      tier: "vip",
    });
    expect(
      contactsList.contacts.some((c) => c.email === "json-alan@example.com"),
    ).toBe(true);
  });
});
