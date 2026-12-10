import type {
  AdminGroupDetail,
  AlertHistoryEntry,
  AlertRule,
  ApiKey,
  AttributionRow,
  BlueprintDetail,
  BlueprintListItem,
  BlueprintValidationIssue,
  BlueprintValidationReport,
  BucketDetail,
  BucketListItem,
  BucketMetric,
  Campaign,
  CampaignStats,
  Contact,
  ContactActivity,
  ContactImportJob,
  ContactPreferences,
  ConversionRow,
  ConversionsStats,
  ConversionTiming,
  CreateBlueprintBody,
  CreateCampaignBody,
  CreateCampaignResponse,
  Deal,
  DealsStats,
  DealsTimeseries,
  DefinedListMeta,
  DeliverabilityDailyPoint,
  DeliverabilityReport,
  DeliverabilitySummary,
  DeliverabilityTemplateRow,
  EmailDetail,
  EmailSend,
  EngineDomainStatus,
  EventListItem,
  Flag,
  FlagTargeting,
  FlagTargetingCondition,
  FxSettingState,
  ImpactOverview,
  Integration,
  JourneyDetail,
  JourneyFunnel,
  JourneyGraph,
  JourneyGraphResponse,
  JourneyImpact,
  JourneyListItem,
  JourneyMetric,
  JourneyState,
  JourneyTemplate,
  LinkDetail,
  OverviewMetrics,
  PortfolioOverview,
  Readiness,
  ReferralBeneficiary,
  ReferralOverview,
  SegmentMembersResponse,
  SerializedBlueprint,
  SourceEntry,
  StreamItem,
  StreamKind,
  StreamOverviewItem,
  StudioSegment,
  Suppression,
  TargetingCatalog,
  TargetingEventName,
  TemplateCatalogEntry,
  TemplateDetail,
  TemplatePreview,
  TemplateReport,
  TimelineEntry,
  UpdateBlueprintBody,
  WebhookEndpoint,
} from "./admin-api";

/**
 * In-memory Forgeline demo dataset powering the zero-backend static Studio demo
 * (`/demo`). Mirrors every `/v1/admin/*` shape so visitors can click through all
 * Studio screens — Overview, Impact (causal holdout lift), Journeys + graph,
 * Templates + HTML previews, Sends, Buckets, Contacts, Events, Campaigns, Flags,
 * Referrals, Groups, Links, Deals, and Settings — and even trigger stateful
 * actions (toggle journeys/flags, fire a test event, unsuppress a contact) with
 * zero infrastructure cost.
 */

const NOW = new Date("2026-12-06T10:30:00Z").getTime();
const isoAgo = (minutes: number): string =>
  new Date(NOW - minutes * 60_000).toISOString();
const dayIso = (daysAgo: number): string =>
  new Date(NOW - daysAgo * 86_400_000).toISOString().slice(0, 10);

type DemoState = {
  journeys: JourneyListItem[];
  buckets: BucketListItem[];
  contacts: Contact[];
  preferences: Map<string, NonNullable<ContactPreferences>>;
  emails: EmailSend[];
  events: EventListItem[];
  flags: Flag[];
  suppressions: Suppression[];
  webhooks: WebhookEndpoint[];
  alertRules: AlertRule[];
  alertHistory: AlertHistoryEntry[];
  apiKeys: ApiKey[];
  blueprints: BlueprintListItem[];
  blueprintGraphs: Record<string, JourneyGraph>;
  campaigns: Campaign[];
  links: LinkDetail[];
  deals: Deal[];
  groups: AdminGroupDetail[];
  streams: StreamOverviewItem[];
  studioTemplates: Map<string, TemplateDetail>;
  segments: StudioSegment[];
  contactImportJobs: Map<string, ContactImportJob>;
  fxBase: string | null;
};

function createInitialState(): DemoState {
  const contacts: Contact[] = [
    {
      id: "cnt_01",
      externalId: "usr_maya_01",
      email: "maya@linearforge.dev",
      properties: {
        name: "Maya Chen",
        plan: "pro",
        company: "LinearForge",
        reposConnected: 14,
        npsScore: 10,
      },
      firstSeenAt: isoAgo(60 * 24 * 45),
      lastSeenAt: isoAgo(12),
      createdAt: isoAgo(60 * 24 * 45),
      updatedAt: isoAgo(12),
    },
    {
      id: "cnt_02",
      externalId: "usr_sam_02",
      email: "sam@parcelgrid.io",
      properties: {
        name: "Sam Okafor",
        plan: "trial",
        company: "ParcelGrid",
        reposConnected: 3,
      },
      firstSeenAt: isoAgo(60 * 24 * 6),
      lastSeenAt: isoAgo(48),
      createdAt: isoAgo(60 * 24 * 6),
      updatedAt: isoAgo(48),
    },
    {
      id: "cnt_03",
      externalId: "usr_alex_03",
      email: "alex@northstar.ai",
      properties: {
        name: "Alex Rivera",
        plan: "team",
        company: "Northstar AI",
        reposConnected: 29,
        npsScore: 9,
      },
      firstSeenAt: isoAgo(60 * 24 * 82),
      lastSeenAt: isoAgo(95),
      createdAt: isoAgo(60 * 24 * 82),
      updatedAt: isoAgo(95),
    },
    {
      id: "cnt_04",
      externalId: "usr_jordan_04",
      email: "jordan@cobaltlabs.co",
      properties: {
        name: "Jordan Patel",
        plan: "free",
        company: "Cobalt Labs",
        reposConnected: 0,
        npsScore: 4,
      },
      firstSeenAt: isoAgo(60 * 24 * 19),
      lastSeenAt: isoAgo(60 * 24 * 9),
      createdAt: isoAgo(60 * 24 * 19),
      updatedAt: isoAgo(60 * 24 * 9),
    },
    {
      id: "cnt_05",
      externalId: "usr_claire_05",
      email: "claire@meridian.sh",
      properties: {
        name: "Claire Dubois",
        plan: "pro",
        company: "Meridian",
        reposConnected: 8,
      },
      firstSeenAt: isoAgo(60 * 24 * 31),
      lastSeenAt: isoAgo(210),
      createdAt: isoAgo(60 * 24 * 31),
      updatedAt: isoAgo(210),
    },
    {
      id: "cnt_06",
      externalId: "usr_devon_06",
      email: "devon@driftworks.dev",
      properties: {
        name: "Devon Brooks",
        plan: "trial",
        company: "Driftworks",
        reposConnected: 1,
      },
      firstSeenAt: isoAgo(60 * 24 * 11),
      lastSeenAt: isoAgo(60 * 18),
      createdAt: isoAgo(60 * 24 * 11),
      updatedAt: isoAgo(60 * 18),
    },
  ];

  const preferences = new Map<string, NonNullable<ContactPreferences>>([
    [
      "cnt_01",
      {
        id: "pref_01",
        userId: "usr_maya_01",
        email: "maya@linearforge.dev",
        unsubscribedAll: false,
        suppressed: false,
        bounceCount: 0,
        categories: { product: true, onboarding: true, changelog: true },
      },
    ],
    [
      "cnt_04",
      {
        id: "pref_04",
        userId: "usr_jordan_04",
        email: "jordan@cobaltlabs.co",
        unsubscribedAll: false,
        suppressed: false,
        bounceCount: 0,
        categories: { product: true, onboarding: true, changelog: false },
      },
    ],
  ]);

  const journeys: JourneyListItem[] = [
    {
      id: "activation-welcome",
      name: "Activation — Welcome Series",
      description:
        "A/B subject line + 48h behavioral branch on first PR review with 10% causal holdout.",
      enabled: true,
      trigger: { event: "user.created" },
      entryLimit: "once",
      goal: "revenue",
      counts: {
        active: 42,
        waiting: 186,
        completed: 2418,
        failed: 2,
        exited: 34,
        held_out: 298,
      },
    },
    {
      id: "conversion-trial-upgrade",
      name: "Conversion — Trial to Paid",
      description:
        "Watches usage milestones and paid-feature attempts; exits instantly on subscription.created.",
      enabled: true,
      trigger: { event: "trial.started" },
      entryLimit: "once",
      goal: "revenue",
      counts: {
        active: 19,
        waiting: 124,
        completed: 612,
        failed: 0,
        exited: 389,
        held_out: 114,
      },
    },
    {
      id: "churn-prevention",
      name: "Churn — Payment Recovery",
      description:
        "3-step escalating dunning sequence that cancels mid-sleep the moment payment.succeeded arrives.",
      enabled: true,
      trigger: { event: "payment.failed" },
      entryLimit: "once_per_period",
      goal: "revenue",
      counts: {
        active: 7,
        waiting: 18,
        completed: 41,
        failed: 0,
        exited: 129,
      },
    },
    {
      id: "reactivation-dormancy",
      name: "Reactivation — Dormant Teams",
      description:
        "Triggered automatically by bucketEntered('went-dormant') with an exitOn app.active guard.",
      enabled: true,
      trigger: { event: "bucket:entered:went-dormant" },
      entryLimit: "once_per_period",
      goal: "revenue",
      counts: {
        active: 11,
        waiting: 63,
        completed: 318,
        failed: 1,
        exited: 147,
        held_out: 54,
      },
    },
    {
      id: "feedback-nps",
      name: "Feedback — 1-Click NPS & Rescue",
      description:
        "1-click semantic email score buttons with 30s scanner-burst protection and detractor trigger.",
      enabled: true,
      trigger: { event: "user.created" },
      entryLimit: "once",
      counts: {
        active: 14,
        waiting: 210,
        completed: 1490,
        failed: 0,
        exited: 12,
      },
    },
  ];

  const buckets: BucketListItem[] = [
    {
      id: "power-users",
      name: "Power Users (10+ PR reviews / 7d)",
      description: "Active engineering teams running Forgeline on every PR.",
      enabled: true,
      kind: "dynamic",
      timeBased: true,
      entryLimit: "unlimited",
      counts: { active: 412, left: 68 },
    },
    {
      id: "trial-expiring-soon",
      name: "Trial Expiring (< 3d left, active)",
      description:
        "High-intent trials who connected a repo but haven't upgraded.",
      enabled: true,
      kind: "dynamic",
      timeBased: true,
      entryLimit: "once_per_period",
      counts: { active: 89, left: 314 },
    },
    {
      id: "went-dormant",
      name: "Went Dormant (7d inactive)",
      description:
        "Previously active contacts with zero app.active events in 7 days.",
      enabled: true,
      kind: "dynamic",
      timeBased: true,
      entryLimit: "unlimited",
      counts: { active: 267, left: 194 },
    },
  ];

  const emails: EmailSend[] = [
    {
      id: "eml_01",
      journeyStateId: "jst_01",
      templateKey: "activation-quickstart",
      messageId: "re_fg_019a",
      fromEmail: "Forgeline <hello@mail.forgeline.dev>",
      toEmail: "maya@linearforge.dev",
      subject: "Welcome to Forgeline — your first AI review in 3 minutes",
      category: "onboarding",
      status: "delivered",
      userId: "usr_maya_01",
      journeyId: "activation-welcome",
      sentAt: isoAgo(180),
      deliveredAt: isoAgo(179),
      openedAt: isoAgo(162),
      clickedAt: isoAgo(159),
      bouncedAt: null,
      complainedAt: null,
      createdAt: isoAgo(180),
      updatedAt: isoAgo(159),
    },
    {
      id: "eml_02",
      journeyStateId: "jst_02",
      templateKey: "conversion-usage-milestone",
      messageId: "re_fg_028b",
      fromEmail: "Forgeline <hello@mail.forgeline.dev>",
      toEmail: "sam@parcelgrid.io",
      subject: "100 PRs reviewed — here's what Pro unlocks for ParcelGrid",
      category: "product",
      status: "delivered",
      userId: "usr_sam_02",
      journeyId: "conversion-trial-upgrade",
      sentAt: isoAgo(90),
      deliveredAt: isoAgo(89),
      openedAt: isoAgo(74),
      clickedAt: isoAgo(70),
      bouncedAt: null,
      complainedAt: null,
      createdAt: isoAgo(90),
      updatedAt: isoAgo(70),
    },
    {
      id: "eml_03",
      journeyStateId: "jst_03",
      templateKey: "churn-payment-failed",
      messageId: "re_fg_037c",
      fromEmail: "Forgeline Billing <billing@mail.forgeline.dev>",
      toEmail: "claire@meridian.sh",
      subject: "Action needed: your latest payment didn't go through",
      category: "transactional",
      status: "delivered",
      userId: "usr_claire_05",
      journeyId: "churn-prevention",
      sentAt: isoAgo(320),
      deliveredAt: isoAgo(319),
      openedAt: isoAgo(305),
      clickedAt: isoAgo(303),
      bouncedAt: null,
      complainedAt: null,
      createdAt: isoAgo(320),
      updatedAt: isoAgo(303),
    },
    {
      id: "eml_04",
      journeyStateId: "jst_04",
      templateKey: "feedback-nps-survey",
      messageId: "re_fg_046d",
      fromEmail: "Doug at Forgeline <doug@mail.forgeline.dev>",
      toEmail: "jordan@cobaltlabs.co",
      subject: "Quick question — how is Forgeline working for your team?",
      category: "product",
      status: "delivered",
      userId: "usr_jordan_04",
      journeyId: "feedback-nps",
      sentAt: isoAgo(520),
      deliveredAt: isoAgo(519),
      openedAt: isoAgo(490),
      clickedAt: isoAgo(488),
      bouncedAt: null,
      complainedAt: null,
      createdAt: isoAgo(520),
      updatedAt: isoAgo(488),
    },
    {
      id: "eml_05",
      journeyStateId: "jst_05",
      templateKey: "conversion-trial-expiring",
      messageId: "re_fg_055e",
      fromEmail: "Forgeline <hello@mail.forgeline.dev>",
      toEmail: "devon@driftworks.dev",
      subject: "Your Forgeline trial ends in 3 days",
      category: "product",
      status: "delivered",
      userId: "usr_devon_06",
      journeyId: "conversion-trial-upgrade",
      sentAt: isoAgo(740),
      deliveredAt: isoAgo(739),
      openedAt: isoAgo(690),
      clickedAt: null,
      bouncedAt: null,
      complainedAt: null,
      createdAt: isoAgo(740),
      updatedAt: isoAgo(690),
    },
    {
      id: "eml_06",
      journeyStateId: null,
      templateKey: "reactivation-checkin",
      messageId: "re_fg_064f",
      fromEmail: "Forgeline <hello@mail.forgeline.dev>",
      toEmail: "old-address@bounced.invalid",
      subject: "Your workspace has been quiet — anything we can help with?",
      category: "product",
      status: "bounced",
      userId: "usr_bounced_99",
      journeyId: "reactivation-dormancy",
      sentAt: isoAgo(1440),
      deliveredAt: null,
      openedAt: null,
      clickedAt: null,
      bouncedAt: isoAgo(1438),
      complainedAt: null,
      createdAt: isoAgo(1440),
      updatedAt: isoAgo(1438),
    },
  ];

  const events: EventListItem[] = [
    {
      id: "evt_01",
      userId: "usr_maya_01",
      event: "subscription.created",
      properties: { plan: "pro", mrr: 149, currency: "USD" },
      occurredAt: isoAgo(14),
      source: "stripe",
      userEmail: "maya@linearforge.dev",
      contactId: "cnt_01",
    },
    {
      id: "evt_02",
      userId: "usr_sam_02",
      event: "usage.milestone_reached",
      properties: { reviews: 100, repo: "parcelgrid/core" },
      occurredAt: isoAgo(92),
      source: "api",
      userEmail: "sam@parcelgrid.io",
      contactId: "cnt_02",
    },
    {
      id: "evt_03",
      userId: "usr_claire_05",
      event: "payment.succeeded",
      properties: { invoiceId: "in_1Qx89", amount: 149, currency: "USD" },
      occurredAt: isoAgo(215),
      source: "stripe",
      userEmail: "claire@meridian.sh",
      contactId: "cnt_05",
    },
    {
      id: "evt_04",
      userId: "usr_jordan_04",
      event: "nps.submitted",
      properties: { score: 4, via: "semantic_email_link" },
      occurredAt: isoAgo(488),
      source: "tracking",
      userEmail: "jordan@cobaltlabs.co",
      contactId: "cnt_04",
    },
    {
      id: "evt_05",
      userId: "usr_alex_03",
      event: "bucket:entered:power-users",
      properties: { bucketId: "power-users", reviews7d: 34 },
      occurredAt: isoAgo(610),
      source: "engine",
      userEmail: "alex@northstar.ai",
      contactId: "cnt_03",
    },
  ];

  const flags: Flag[] = [
    {
      id: "flg_01",
      key: "ai-pr-summary-v2",
      name: "AI PR Summary v2",
      description:
        "Roll out structured diff risk scoring to Power Users first.",
      enabled: true,
      type: "boolean",
      variants: [],
      defaultValue: false,
      targeting: { type: "bucket", bucketId: "power-users" },
      rollout: 100,
      conditionSets: [
        {
          description: "Power Users bucket",
          targeting: { type: "bucket", bucketId: "power-users" },
          rollout: 100,
        },
      ],
      origin: "native",
      archivedAt: null,
      createdAt: isoAgo(60 * 24 * 20),
      updatedAt: isoAgo(60 * 5),
    },
    {
      id: "flg_02",
      key: "upgrade-banner-copy",
      name: "Trial Upgrade Banner Copy",
      description: "Multivariate in-app banner test for expiring trials.",
      enabled: true,
      type: "multivariate",
      variants: [
        { key: "control", value: "Upgrade to Pro", weight: 50 },
        { key: "usage", value: "Unlock unlimited PR reviews", weight: 50 },
      ],
      defaultValue: "Upgrade to Pro",
      targeting: { type: "bucket", bucketId: "trial-expiring-soon" },
      rollout: 100,
      conditionSets: [
        {
          description: "Expiring trials",
          targeting: { type: "bucket", bucketId: "trial-expiring-soon" },
          rollout: 100,
        },
      ],
      origin: "native",
      archivedAt: null,
      createdAt: isoAgo(60 * 24 * 9),
      updatedAt: isoAgo(60 * 12),
    },
  ];

  const suppressions: Suppression[] = [
    {
      id: "sup_01",
      userId: "usr_bounced_99",
      email: "old-address@bounced.invalid",
      unsubscribedAll: false,
      suppressed: true,
      bounceCount: 3,
      categories: {},
      suppressedAt: isoAgo(1438),
      lastBounceAt: isoAgo(1438),
    },
    {
      id: "sup_02",
      userId: "usr_optout_88",
      email: "quiet-dev@example.net",
      unsubscribedAll: true,
      suppressed: false,
      bounceCount: 0,
      categories: { onboarding: false, product: false },
      suppressedAt: null,
      lastBounceAt: null,
    },
  ];

  const apiKeys: ApiKey[] = [
    {
      id: "key_01",
      name: "Production ingest (Forgeline API)",
      keyPrefix: "hsk_live_9a4f",
      scopes: ["ingest", "contacts", "emails"],
      createdBy: "demo@forgeline.dev",
      lastUsedAt: isoAgo(2),
      revokedAt: null,
      expiresAt: null,
      createdAt: isoAgo(60 * 24 * 60),
    },
    {
      id: "key_02",
      name: "Browser SDK publishable key",
      keyPrefix: "pk_live_3c8e",
      scopes: ["ingest"],
      createdBy: "demo@forgeline.dev",
      lastUsedAt: isoAgo(1),
      revokedAt: null,
      expiresAt: null,
      createdAt: isoAgo(60 * 24 * 60),
    },
    {
      id: "key_03",
      name: "CI simulate & deploy probe",
      keyPrefix: "hsk_live_7b11",
      scopes: ["read"],
      createdBy: "demo@forgeline.dev",
      lastUsedAt: isoAgo(420),
      revokedAt: null,
      expiresAt: null,
      createdAt: isoAgo(60 * 24 * 14),
    },
  ];

  const blueprints: BlueprintListItem[] = [
    {
      id: "bp_enterprise_concierge",
      name: "Enterprise Concierge Onboarding (Agent Draft)",
      description:
        "Prototyped via @hogsend/mcp — ready to promote to TypeScript with `hogsend blueprints promote`.",
      status: "draft",
      version: 2,
      triggerEvent: "organization.created",
      triggerWhere: [
        { type: "property", property: "seats", operator: "gte", value: 10 },
      ],
      entryLimit: "once",
      entryPeriod: null,
      exitOn: [{ event: "subscription.created" }],
      suppress: { hours: 24 },
      source: "mcp",
      createdBy: "claude-code",
      promotedAt: null,
      promotedToJourneyId: null,
      createdAt: isoAgo(60 * 30),
      updatedAt: isoAgo(60 * 4),
      counts: { active: 0, waiting: 0, completed: 0, failed: 0, exited: 0 },
    },
  ];

  const blueprintGraphs: Record<string, JourneyGraph> = {
    bp_enterprise_concierge: {
      journeyId: "bp_enterprise_concierge",
      nodes: [
        {
          id: "start",
          type: "start",
          title: "Trigger",
          subtitle: "organization.created",
        },
        {
          id: "step_1",
          type: "send",
          title: "Send concierge welcome",
          subtitle: "activation-quickstart",
          meta: { template: "activation-quickstart" },
        },
        {
          id: "step_2",
          type: "sleep",
          title: "Wait 48 hours",
          subtitle: "48 hours",
          meta: { duration: { hours: 48 } },
        },
        {
          id: "step_3",
          type: "wait",
          title: "Wait for repo connected",
          subtitle: "repo.connected",
          meta: { event: "repo.connected", timeout: { hours: 72 } },
        },
        {
          id: "end",
          type: "end-completed",
          title: "Completed",
        },
      ],
      edges: [
        { id: "e_start_1", source: "start", target: "step_1", kind: "default" },
        { id: "e_1_2", source: "step_1", target: "step_2", kind: "default" },
        { id: "e_2_3", source: "step_2", target: "step_3", kind: "default" },
        { id: "e_3_end", source: "step_3", target: "end", kind: "default" },
      ],
    },
  };

  const campaigns: Campaign[] = [
    {
      id: "cmp_q4_release",
      name: "Q4 Release — Monorepo Diff Engine 2.0",
      status: "sent",
      audienceKind: "bucket",
      audienceId: "power-users",
      templateKey: "marketing-product-update",
      subject: "Forgeline 2.0: 4x faster PR reviews across monorepos",
      fromEmail: "Forgeline <updates@mail.forgeline.dev>",
      totalRecipients: 412,
      sentCount: 408,
      skippedCount: 4,
      failedCount: 0,
      steps: [
        {
          kind: "send",
          template: "marketing-product-update",
          subject: "Forgeline 2.0: 4x faster PR reviews across monorepos",
        },
      ],
      currentStep: 0,
      nextStepAt: null,
      scheduledAt: isoAgo(60 * 24 * 5),
      canceledAt: null,
      startedAt: isoAgo(60 * 24 * 5),
      completedAt: isoAgo(60 * 24 * 5 - 3),
      createdAt: isoAgo(60 * 24 * 6),
    },
  ];

  const links: LinkDetail[] = [
    {
      id: "lnk_01",
      trackedLinkId: "tl_01",
      originalUrl: "https://forgeline.dev/changelog/v2",
      type: "public",
      ownerContactId: null,
      slug: "v2-launch",
      vanityUrl: "https://api.forgeline.dev/l/v2-launch",
      label: "Forgeline 2.0 Launch Changelog",
      description: "Primary CTA in Q4 product update broadcast.",
      appendRef: true,
      campaign: "q4-release",
      source: "email",
      distinctId: null,
      createdBy: "demo@forgeline.dev",
      clickCount: 318,
      scanCount: 24,
      url: "https://api.forgeline.dev/v1/t/c/tl_01",
      createdAt: isoAgo(60 * 24 * 6),
      updatedAt: isoAgo(60 * 3),
      archivedAt: null,
      clicks: [
        {
          id: "clk_01",
          trackedLinkId: "tl_01",
          clickedAt: isoAgo(42),
          ipAddress: "203.0.113.14",
          userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)",
          visitorDistinctId: "usr_maya_01",
          visitorKind: "token",
          arrivedAt: isoAgo(42),
        },
      ],
      destinations: [
        {
          url: "https://forgeline.dev/changelog/v2",
          clicks: 318,
          scans: 24,
          firstAt: isoAgo(60 * 24 * 5),
          lastAt: isoAgo(42),
        },
      ],
      arrivalCount: 289,
      identifiedArrivalCount: 244,
    },
  ];

  const deals: Deal[] = [
    {
      id: "dl_01",
      provider: "stripe",
      externalId: "sub_northstar_team",
      contactId: "cnt_03",
      contactEmail: "alex@northstar.ai",
      pipelineId: "self-serve",
      funnelId: "saas-revenue",
      stageId: "won",
      canonicalStage: "sold",
      value: 599,
      currency: "USD",
      quotedAt: isoAgo(60 * 24 * 12),
      soldAt: isoAgo(60 * 24 * 10),
      lostAt: null,
      lastStageAt: isoAgo(60 * 24 * 10),
      createdAt: isoAgo(60 * 24 * 14),
    },
    {
      id: "dl_02",
      provider: "stripe",
      externalId: "sub_linearforge_pro",
      contactId: "cnt_01",
      contactEmail: "maya@linearforge.dev",
      pipelineId: "self-serve",
      funnelId: "saas-revenue",
      stageId: "won",
      canonicalStage: "sold",
      value: 149,
      currency: "USD",
      quotedAt: isoAgo(60 * 24 * 2),
      soldAt: isoAgo(14),
      lostAt: null,
      lastStageAt: isoAgo(14),
      createdAt: isoAgo(60 * 24 * 4),
    },
    {
      id: "dl_03",
      provider: "stripe",
      externalId: "trial_parcelgrid",
      contactId: "cnt_02",
      contactEmail: "sam@parcelgrid.io",
      pipelineId: "self-serve",
      funnelId: "saas-revenue",
      stageId: "quoted",
      canonicalStage: "quoted",
      value: 299,
      currency: "USD",
      quotedAt: isoAgo(90),
      soldAt: null,
      lostAt: null,
      lastStageAt: isoAgo(90),
      createdAt: isoAgo(60 * 24 * 6),
    },
  ];

  const groups: AdminGroupDetail[] = [
    {
      id: "grp_01",
      groupType: "company",
      groupKey: "northstar.ai",
      displayName: "Northstar AI",
      properties: { plan: "team", seats: 18, industry: "AI Infrastructure" },
      memberCount: 18,
      revenueTotals: [{ currency: "USD", total: 7188 }],
      revenueBase: 7188,
      firstSeenAt: isoAgo(60 * 24 * 82),
      lastSeenAt: isoAgo(95),
      recentMembers: [
        {
          contactId: "cnt_03",
          email: "alex@northstar.ai",
          externalId: "usr_alex_03",
          role: "owner",
          joinedAt: isoAgo(60 * 24 * 82),
        },
      ],
      recentEvents: [
        {
          id: "evt_05",
          event: "bucket:entered:power-users",
          occurredAt: isoAgo(610),
          userId: "usr_alex_03",
        },
      ],
    },
    {
      id: "grp_02",
      groupType: "company",
      groupKey: "linearforge.dev",
      displayName: "LinearForge",
      properties: { plan: "pro", seats: 6, industry: "Developer Tools" },
      memberCount: 6,
      revenueTotals: [{ currency: "USD", total: 1788 }],
      revenueBase: 1788,
      firstSeenAt: isoAgo(60 * 24 * 45),
      lastSeenAt: isoAgo(12),
      recentMembers: [
        {
          contactId: "cnt_01",
          email: "maya@linearforge.dev",
          externalId: "usr_maya_01",
          role: "owner",
          joinedAt: isoAgo(60 * 24 * 45),
        },
      ],
      recentEvents: [
        {
          id: "evt_01",
          event: "subscription.created",
          occurredAt: isoAgo(14),
          userId: "usr_maya_01",
        },
      ],
    },
  ];

  const streams: StreamOverviewItem[] = [
    {
      id: "str_app",
      slug: "forgeline-app",
      name: "Forgeline Web App",
      description: "Core product workspace, PR reviews, and repo integrations",
      kind: "web",
      origins: ["https://app.forgeline.dev"],
      color: "#f64838",
      lastEventAt: isoAgo(4),
      archivedAt: null,
      health: "live",
      createdAt: isoAgo(60 * 24 * 120),
      updatedAt: isoAgo(4),
      events24h: 18420,
      events7d: 112400,
      activeContacts24h: 1180,
      activeContacts7d: 3420,
      keyCount: 2,
    },
    {
      id: "str_marketing",
      slug: "marketing-site",
      name: "Marketing Site",
      description: "Landing pages, pricing calculator, and interactive demo",
      kind: "web",
      origins: ["https://forgeline.dev", "https://www.forgeline.dev"],
      color: "#3b82f6",
      lastEventAt: isoAgo(9),
      archivedAt: null,
      health: "live",
      createdAt: isoAgo(60 * 24 * 120),
      updatedAt: isoAgo(9),
      events24h: 9240,
      events7d: 58900,
      activeContacts24h: 2140,
      activeContacts7d: 9810,
      keyCount: 1,
    },
    {
      id: "str_docs",
      slug: "docs-changelog",
      name: "Docs & Changelog",
      description: "Developer documentation, guides, and public release notes",
      kind: "web",
      origins: ["https://docs.forgeline.dev"],
      color: "#10b981",
      lastEventAt: isoAgo(22),
      archivedAt: null,
      health: "live",
      createdAt: isoAgo(60 * 24 * 90),
      updatedAt: isoAgo(22),
      events24h: 4110,
      events7d: 26300,
      activeContacts24h: 640,
      activeContacts7d: 2190,
      keyCount: 1,
    },
    {
      id: "str_billing",
      slug: "billing-backend",
      name: "Billing & Stripe Sync",
      description: "Server-side subscription lifecycle and invoice webhooks",
      kind: "backend",
      origins: [],
      color: "#8b5cf6",
      lastEventAt: isoAgo(95),
      archivedAt: null,
      health: "quiet",
      createdAt: isoAgo(60 * 24 * 110),
      updatedAt: isoAgo(95),
      events24h: 312,
      events7d: 2140,
      activeContacts24h: 194,
      activeContacts7d: 890,
      keyCount: 1,
    },
  ];

  // Tag initial demo events across streams so portfolio filtering shines.
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev) continue;
    const assigned = streams[i % streams.length];
    if (assigned) {
      ev.streamId = assigned.id;
      ev.stream = {
        id: assigned.id,
        slug: assigned.slug,
        name: assigned.name,
        color: assigned.color,
      };
    }
  }

  const webhooks: WebhookEndpoint[] = [
    {
      id: "wh_01",
      url: "https://api.forgeline.dev/hooks/hogsend-events",
      description: "Primary lifecycle event sink for billing & CRM sync",
      eventTypes: [
        "contact.created",
        "contact.unsubscribed",
        "email.delivered",
        "email.bounced",
        "email.complained",
        "journey.completed",
      ],
      secretPrefix: "whsec_4f9a2c",
      kind: "webhook",
      config: null,
      status: "enabled",
      organizationId: null,
      lastDeliveryAt: isoAgo(7),
      createdAt: isoAgo(60 * 24 * 30),
      updatedAt: isoAgo(7),
    },
    {
      id: "wh_02",
      url: "https://staging.forgeline.dev/hooks/hogsend",
      description: "Staging replay target (paused outside release windows)",
      eventTypes: ["email.bounced", "email.complained", "referral.converted"],
      secretPrefix: "whsec_91bc0e",
      kind: "webhook",
      config: null,
      status: "disabled",
      organizationId: null,
      lastDeliveryAt: isoAgo(60 * 48),
      createdAt: isoAgo(60 * 24 * 12),
      updatedAt: isoAgo(60 * 48),
    },
  ];

  const alertRules: AlertRule[] = [
    {
      id: "alr_01",
      name: "Bounce rate spike",
      type: "bounce_rate_exceeded",
      threshold: { rate: 0.05, windowMinutes: 60 },
      channel: "slack",
      channelConfig: {
        webhookUrl: "https://hooks.slack.com/services/T000/B000/forgeline-ops",
      },
      enabled: true,
      cooldownMinutes: 60,
      lastFiredAt: isoAgo(60 * 26),
      createdAt: isoAgo(60 * 24 * 20),
      updatedAt: isoAgo(60 * 26),
    },
    {
      id: "alr_02",
      name: "Journey failures",
      type: "journey_failure_spike",
      threshold: { count: 5, windowMinutes: 30 },
      channel: "webhook",
      channelConfig: {
        url: "https://api.forgeline.dev/ops/pagerduty-bridge",
      },
      enabled: true,
      cooldownMinutes: 30,
      lastFiredAt: isoAgo(60 * 8),
      createdAt: isoAgo(60 * 24 * 18),
      updatedAt: isoAgo(60 * 8),
    },
    {
      id: "alr_03",
      name: "Complaint rate guard",
      type: "high_complaint_rate",
      threshold: { rate: 0.01, windowMinutes: 60 },
      channel: "email",
      channelConfig: { to: "ops@forgeline.dev" },
      enabled: false,
      cooldownMinutes: 120,
      lastFiredAt: null,
      createdAt: isoAgo(60 * 24 * 10),
      updatedAt: isoAgo(60 * 24 * 5),
    },
  ];

  const alertHistory: AlertHistoryEntry[] = [
    {
      id: "alh_01",
      alertRuleId: "alr_02",
      payload: { failures: 6, threshold: 5, windowMinutes: 30 },
      deliveryStatus: "sent",
      error: null,
      createdAt: isoAgo(60 * 8),
    },
    {
      id: "alh_02",
      alertRuleId: "alr_01",
      payload: { bounced: 14, total: 240, rate: 0.0583, threshold: 0.05 },
      deliveryStatus: "sent",
      error: null,
      createdAt: isoAgo(60 * 26),
    },
    {
      id: "alh_03",
      alertRuleId: "alr_02",
      payload: { failures: 5, threshold: 5, windowMinutes: 30 },
      deliveryStatus: "failed",
      error: "HTTP 502 from pagerduty-bridge",
      createdAt: isoAgo(60 * 74),
    },
  ];

  const segments: StudioSegment[] = [
    {
      id: "pro-power-builders",
      name: "Pro power builders",
      description: "Pro-plan contacts with 5+ connected repositories.",
      enabled: true,
      targeting: {
        type: "composite",
        operator: "and",
        conditions: [
          { type: "property", property: "plan", operator: "eq", value: "pro" },
          {
            type: "property",
            property: "reposConnected",
            operator: "gte",
            value: 5,
          },
        ],
      },
      archivedAt: null,
      createdAt: isoAgo(60 * 24 * 12),
      updatedAt: isoAgo(60 * 6),
    },
    {
      id: "nps-promoters",
      name: "NPS promoters (9–10)",
      description: "Highly satisfied workspaces ready for case-study outreach.",
      enabled: true,
      targeting: {
        type: "composite",
        operator: "and",
        conditions: [
          {
            type: "property",
            property: "npsScore",
            operator: "gte",
            value: 9,
          },
        ],
      },
      archivedAt: null,
      createdAt: isoAgo(60 * 24 * 7),
      updatedAt: isoAgo(60 * 2),
    },
  ];

  return {
    journeys,
    buckets,
    contacts,
    preferences,
    emails,
    events,
    flags,
    suppressions,
    webhooks,
    alertRules,
    alertHistory,
    apiKeys,
    blueprints,
    blueprintGraphs,
    campaigns,
    links,
    deals,
    groups,
    streams,
    studioTemplates: new Map(),
    segments,
    contactImportJobs: new Map(),
    fxBase: "USD",
  };
}

const state = createInitialState();

const TEMPLATE_CATALOG: TemplateCatalogEntry[] = [
  {
    key: "activation-quickstart",
    defaultSubject: "Welcome to Forgeline — your first AI review in 3 minutes",
    category: "onboarding",
    hasPreview: true,
  },
  {
    key: "activation-nudge",
    defaultSubject: "Still haven't connected a repo? Start in 60 seconds",
    category: "onboarding",
    hasPreview: true,
  },
  {
    key: "conversion-usage-milestone",
    defaultSubject: "100 PRs reviewed — here's what Pro unlocks",
    category: "product",
    hasPreview: true,
  },
  {
    key: "conversion-trial-expiring",
    defaultSubject: "Your Forgeline trial ends in 3 days",
    category: "product",
    hasPreview: true,
  },
  {
    key: "churn-payment-failed",
    defaultSubject: "Action needed: your latest payment didn't go through",
    category: "transactional",
    hasPreview: true,
  },
  {
    key: "feedback-nps-survey",
    defaultSubject: "Quick question — how is Forgeline working for your team?",
    category: "product",
    hasPreview: true,
  },
  {
    key: "reactivation-checkin",
    defaultSubject: "Your workspace has been quiet — anything we can unblock?",
    category: "product",
    hasPreview: true,
  },
  {
    key: "marketing-product-update",
    defaultSubject: "Forgeline 2.0: 4x faster PR reviews across monorepos",
    category: "marketing",
    hasPreview: true,
  },
];

function buildTemplatePreview(key: string): TemplatePreview {
  const entry =
    TEMPLATE_CATALOG.find((t) => t.key === key) ?? TEMPLATE_CATALOG[0]!;
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:32px;background:#0a0a0c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e5e7eb;">
      <div style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#f64838;margin-bottom:12px;">Forgeline · ${entry.category ?? "lifecycle"}</div>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0a0a0c;">${entry.defaultSubject}</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">
        Rendered with React Email inside <code>@hogsend/engine</code> with first-party open/click tracking, RFC 8058 one-click unsubscribe headers, and provider-neutral delivery.
      </p>
      <a href="https://forgeline.dev/app" style="display:inline-block;background:#0a0a0c;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:500;">
        Open Forgeline workspace →
      </a>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #f3f4f6;font-size:12px;color:#6b7280;">
        Template key: <code>${entry.key}</code> · Sent via Hogsend tracked mailer
      </p>
    </div>
  </body>
</html>`;
  return {
    key: entry.key,
    subject: entry.defaultSubject,
    category: entry.category,
    preview: "Rendered from React Email in @hogsend/engine",
    html,
    text: `${entry.defaultSubject}\n\nOpen Forgeline workspace: https://forgeline.dev/app`,
    source: "code",
  };
}

function demoInterpolate(
  template: string,
  props: Record<string, unknown>,
  escapeHtml: boolean,
): string {
  const esc = (v: string) =>
    v
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  return template.replace(
    /\{\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}\}|\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_m, rawKey?: string, escKey?: string) => {
      const path = rawKey ?? escKey ?? "";
      let cur: unknown = props;
      for (const seg of path.split(".")) {
        if (cur && typeof cur === "object" && Object.hasOwn(cur, seg)) {
          cur = (cur as Record<string, unknown>)[seg];
        } else {
          cur = undefined;
          break;
        }
      }
      if (cur === null || cur === undefined) return "";
      const str = String(cur);
      return escapeHtml && !rawKey ? esc(str) : str;
    },
  );
}

function demoHtmlToText(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function matchesDemoTargeting(
  contact: Contact,
  node: FlagTargeting | FlagTargetingCondition[],
): boolean {
  if (Array.isArray(node)) {
    return node.every((c) => matchesDemoTargeting(contact, c));
  }
  if (node.type === "composite") {
    if (node.conditions.length === 0) return true;
    return node.operator === "and"
      ? node.conditions.every((c) => matchesDemoTargeting(contact, c))
      : node.conditions.some((c) => matchesDemoTargeting(contact, c));
  }
  if (node.type === "property") {
    const val = contact.properties[node.property];
    switch (node.operator) {
      case "exists":
        return val !== undefined && val !== null && val !== "";
      case "not_exists":
        return val === undefined || val === null || val === "";
      case "eq":
        return val === node.value || String(val) === String(node.value);
      case "neq":
        return val !== node.value && String(val) !== String(node.value);
      case "gt":
        return typeof val === "number" && val > Number(node.value);
      case "gte":
        return typeof val === "number" && val >= Number(node.value);
      case "lt":
        return typeof val === "number" && val < Number(node.value);
      case "lte":
        return typeof val === "number" && val <= Number(node.value);
      case "contains":
        return (
          typeof val === "string" &&
          val.toLowerCase().includes(String(node.value ?? "").toLowerCase())
        );
      default:
        return true;
    }
  }
  return true;
}

const RESERVED_EVENT_PREFIXES = [
  "email.",
  "email:",
  "journey.",
  "journey:",
  "bucket.",
  "bucket:",
  "contact.",
  "contact:",
];

function validateDemoBlueprintGraph(raw: unknown): BlueprintValidationReport {
  const issues: BlueprintValidationIssue[] = [];
  if (!raw || typeof raw !== "object") {
    return {
      valid: false,
      issues: [
        { path: [], code: "invalid_type", message: "Graph must be an object" },
      ],
    };
  }
  const graph = raw as Partial<JourneyGraph>;
  if (!graph.journeyId || typeof graph.journeyId !== "string") {
    issues.push({
      path: ["journeyId"],
      code: "invalid_string",
      message: "journeyId is required",
    });
  }
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const starts = nodes.filter((n) => n.type === "start");
  if (starts.length === 0) {
    issues.push({
      path: ["nodes"],
      code: "missing_start_node",
      message: "graph has no start node — a blueprint needs exactly one",
    });
  } else if (starts.length > 1) {
    issues.push({
      nodeId: starts[1]?.id,
      path: ["nodes"],
      code: "multiple_start_nodes",
      message: "a blueprint has exactly one start node",
    });
  }
  const nodeIds = new Set<string>();
  const templateKeys = new Set([
    ...TEMPLATE_CATALOG.map((t) => t.key),
    ...state.studioTemplates.keys(),
  ]);
  nodes.forEach((node, idx) => {
    if (nodeIds.has(node.id)) {
      issues.push({
        nodeId: node.id,
        path: ["nodes", idx, "id"],
        code: "duplicate_node_id",
        message: `node "${node.id}": duplicate node id`,
      });
    }
    nodeIds.add(node.id);
    if (node.type === "send") {
      const tpl = node.meta?.template;
      if (!tpl) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "template"],
          code: "invalid_type",
          message: `node "${node.id}": template is required`,
        });
      } else if (!templateKeys.has(tpl)) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "template"],
          code: "unknown_template",
          message: `node "${node.id}": "${tpl}" is not a registered template key`,
        });
      }
    } else if (node.type === "sleep") {
      const dur = node.meta?.duration;
      if (
        !dur ||
        (dur.hours === undefined &&
          dur.minutes === undefined &&
          dur.seconds === undefined)
      ) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "duration"],
          code: "invalid_duration",
          message: `node "${node.id}": duration must set hours, minutes, or seconds`,
        });
      }
    } else if (node.type === "wait") {
      if (!node.meta?.event) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "event"],
          code: "invalid_type",
          message: `node "${node.id}": event is required`,
        });
      }
      const timeout = node.meta?.timeout;
      if (
        !timeout ||
        (timeout.hours === undefined &&
          timeout.minutes === undefined &&
          timeout.seconds === undefined)
      ) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "timeout"],
          code: "invalid_duration",
          message: `node "${node.id}": timeout must set hours, minutes, or seconds`,
        });
      }
    } else if (node.type === "trigger") {
      const ev = node.meta?.event;
      if (!ev) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "event"],
          code: "invalid_type",
          message: `node "${node.id}": trigger event is required`,
        });
      } else if (
        RESERVED_EVENT_PREFIXES.some((p) => ev.toLowerCase().startsWith(p))
      ) {
        issues.push({
          nodeId: node.id,
          path: ["nodes", idx, "meta", "event"],
          code: "reserved_event",
          message: `node "${node.id}": event "${ev}" uses a reserved namespace`,
        });
      }
    }
  });
  edges.forEach((edge, idx) => {
    if (!nodeIds.has(edge.source)) {
      issues.push({
        edgeId: edge.id,
        path: ["edges", idx, "source"],
        code: "unknown_edge_source",
        message: `edge "${edge.id}": unknown source "${edge.source}"`,
      });
    }
    if (!nodeIds.has(edge.target)) {
      issues.push({
        edgeId: edge.id,
        path: ["edges", idx, "target"],
        code: "unknown_edge_target",
        message: `edge "${edge.id}": unknown target "${edge.target}"`,
      });
    }
  });
  return { valid: issues.length === 0, issues };
}

function buildBlueprintGraphResponse(
  graph: JourneyGraph,
): JourneyGraphResponse {
  const nodes: JourneyGraphResponse["metrics"]["nodes"] = {};
  for (const node of graph.nodes) {
    nodes[node.id] = {
      live: 0,
      failed: 0,
      ...(node.type === "send" && node.meta?.template
        ? { templateKey: node.meta.template }
        : {}),
    };
  }
  return {
    graph,
    metrics: {
      enrolled: 0,
      terminals: { completed: 0, failed: 0, exited: 0 },
      nodes,
    },
  };
}

function buildJourneyGraph(journeyId: string): JourneyGraphResponse {
  const j =
    state.journeys.find((x) => x.id === journeyId) ?? state.journeys[0]!;
  return {
    graph: {
      journeyId: j.id,
      source: { path: `apps/api/src/journeys/${j.id}.ts`, line: 5 },
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          title: j.trigger.event,
          subtitle: "Trigger event",
          meta: { event: j.trigger.event },
        },
        {
          id: "send_1",
          type: "send",
          title: "Initial email",
          subtitle: "activation-quickstart",
          meta: { template: "activation-quickstart" },
        },
        {
          id: "wait_1",
          type: "sleep",
          title: "Wait 48h",
          subtitle: "post-welcome",
          meta: { duration: { hours: 48 } },
        },
        {
          id: "branch_1",
          type: "branch",
          title: "Activated?",
          subtitle: "feature.used",
        },
        {
          id: "send_activated",
          type: "send",
          title: "Power workflows",
          subtitle: "activation-feature-highlight",
          meta: { template: "activation-feature-highlight" },
        },
        {
          id: "send_nudge",
          type: "send",
          title: "Setup nudge",
          subtitle: "activation-nudge",
          meta: { template: "activation-nudge" },
        },
        {
          id: "end",
          type: "end-completed",
          title: "Completed",
        },
      ],
      edges: [
        { id: "e1", source: "trigger", target: "send_1", kind: "default" },
        { id: "e2", source: "send_1", target: "wait_1", kind: "default" },
        { id: "e3", source: "wait_1", target: "branch_1", kind: "default" },
        {
          id: "e4",
          source: "branch_1",
          target: "send_activated",
          kind: "conditional-true",
          label: "Yes",
        },
        {
          id: "e5",
          source: "branch_1",
          target: "send_nudge",
          kind: "conditional-false",
          label: "No",
        },
        {
          id: "e6",
          source: "send_activated",
          target: "end",
          kind: "default",
        },
        { id: "e7", source: "send_nudge", target: "end", kind: "default" },
      ],
    },
    metrics: {
      enrolled:
        j.counts.active +
        j.counts.waiting +
        j.counts.completed +
        j.counts.exited +
        j.counts.failed,
      terminals: {
        completed: j.counts.completed,
        failed: j.counts.failed,
        exited: j.counts.exited,
      },
      nodes: {
        trigger: { live: j.counts.active, failed: 0 },
        send_1: {
          live: 14,
          failed: 0,
          templateKey: "activation-quickstart",
        },
        wait_1: { live: j.counts.waiting, failed: 0 },
        send_activated: {
          live: 8,
          failed: 0,
          templateKey: "activation-feature-highlight",
        },
        send_nudge: {
          live: 6,
          failed: j.counts.failed,
          templateKey: "activation-nudge",
        },
      },
    },
  };
}

function buildJourneyImpact(journeyId: string): JourneyImpact {
  return {
    journeyId,
    days: 90,
    goal: { definitionId: "revenue", source: "goal", name: "Paid upgrade" },
    holdout: { percent: 10 },
    currentVersionHash: "v68_9f3c2a",
    currentVersionLabel: "2026-07-welcome-subject-ab",
    overall: {
      causal: true,
      treatment: {
        contacts: 2682,
        converters: 429,
        rate: 0.16,
        value: [{ currency: "USD", value: 63921 }],
      },
      control: {
        contacts: 298,
        converters: 36,
        rate: 0.1208,
        value: [{ currency: "USD", value: 5364 }],
      },
      verdict: {
        liftPercent: 32.4,
        winProbability: 0.968,
        suppressed: false,
        smallSample: false,
      },
    },
    versions: [
      {
        hash: "v68_9f3c2a",
        label: "2026-07-welcome-subject-ab",
        firstEnrolledAt: isoAgo(60 * 24 * 60),
        lastEnrolledAt: isoAgo(15),
        enrollments: 2682,
        converters: 429,
        rate: 0.16,
        liftVsControl: {
          causal: true,
          control: { contacts: 298, converters: 36, rate: 0.1208 },
          liftPercent: 32.4,
          winProbability: 0.968,
          suppressed: false,
          smallSample: false,
        },
      },
    ],
    variants: [
      {
        key: "welcome-subject",
        arms: [
          {
            arm: "outcome",
            enrollments: 1344,
            converters: 236,
            rate: 0.1756,
            engagement: {
              causal: false,
              sends: 1344,
              opened: 912,
              clicked: 418,
            },
            liftVsControl: {
              causal: true,
              liftPercent: 45.3,
              winProbability: 0.991,
              suppressed: false,
              smallSample: false,
            },
          },
          {
            arm: "setup",
            enrollments: 1338,
            converters: 193,
            rate: 0.1442,
            engagement: {
              causal: false,
              sends: 1338,
              opened: 781,
              clicked: 309,
            },
            liftVsControl: {
              causal: true,
              liftPercent: 19.4,
              winProbability: 0.842,
              suppressed: false,
              smallSample: false,
            },
          },
        ],
      },
    ],
  };
}

function buildImpactOverview(days: number): ImpactOverview {
  return {
    days,
    model: "timeDecay",
    rankedBy: "converters",
    journeys: [
      {
        journeyId: "activation-welcome",
        name: "Activation — Welcome Series",
        registered: true,
        versionLabel: "2026-07-welcome-subject-ab",
        goalDefinitionId: "revenue",
        holdoutPercent: 10,
        observational: {
          causal: false,
          enrollments: 2682,
          converters: 429,
          rate: 0.16,
        },
        attributed: {
          causal: false,
          model: "timeDecay",
          values: [{ currency: "USD", value: 63921, conversions: 429 }],
        },
        lift: {
          causal: true,
          control: { contacts: 298, converters: 36, rate: 0.1208 },
          liftPercent: 32.4,
          winProbability: 0.968,
          suppressed: false,
          smallSample: false,
        },
      },
      {
        journeyId: "conversion-trial-upgrade",
        name: "Conversion — Trial to Paid",
        registered: true,
        versionLabel: "2026-07-baseline",
        goalDefinitionId: "revenue",
        holdoutPercent: 10,
        observational: {
          causal: false,
          enrollments: 1144,
          converters: 389,
          rate: 0.34,
        },
        attributed: {
          causal: false,
          model: "timeDecay",
          values: [{ currency: "USD", value: 57961, conversions: 389 }],
        },
        lift: {
          causal: true,
          control: { contacts: 114, converters: 31, rate: 0.2719 },
          liftPercent: 25.0,
          winProbability: 0.934,
          suppressed: false,
          smallSample: false,
        },
      },
      {
        journeyId: "churn-prevention",
        name: "Churn — Payment Recovery",
        registered: true,
        versionLabel: "2026-07-baseline",
        goalDefinitionId: "revenue",
        holdoutPercent: null,
        observational: {
          causal: false,
          enrollments: 195,
          converters: 129,
          rate: 0.6615,
        },
        attributed: {
          causal: false,
          model: "timeDecay",
          values: [{ currency: "USD", value: 19221, conversions: 129 }],
        },
        lift: null,
      },
    ],
    campaigns: {
      causal: false,
      rows: [
        {
          campaignId: "cmp_q4_release",
          name: "Q4 Release — Monorepo Diff Engine 2.0",
          status: "sent",
          sends: 408,
          delivered: 405,
          opened: 294,
          clicked: 142,
          attributed: [{ currency: "USD", value: 8940, conversions: 18 }],
        },
      ],
    },
    globalControl: {
      state: "computed",
      causal: true,
      percent: 5,
      contactsScanned: 4820,
      treatment: { contacts: 4579, converters: 816, rate: 0.1782 },
      control: { contacts: 241, converters: 33, rate: 0.1369 },
      liftPercent: 30.2,
      winProbability: 0.954,
      suppressed: false,
      smallSample: false,
    },
  };
}

export async function handleDemoRequest<T>(
  method: string,
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
  body?: unknown,
): Promise<T> {
  const m = method.toUpperCase();
  const clean = path.split("?")[0] ?? path;

  // Auth / health
  if (clean === "/v1/auth/status") {
    return { needsSetup: false } as T;
  }
  if (clean === "/v1/health") {
    return { status: "ok", mode: "demo", version: "0.68.0" } as T;
  }

  // Streams (multi-app portfolio)
  if (clean === "/v1/admin/streams/overview") {
    const active = state.streams.filter((s) => !s.archivedAt);
    const portfolio: PortfolioOverview = {
      totals: {
        streams: active.length,
        liveStreams: active.filter((s) => s.health === "live").length,
        events24h: active.reduce((acc, s) => acc + s.events24h, 0),
        events7d: active.reduce((acc, s) => acc + s.events7d, 0),
        activeContacts24h: Math.round(
          active.reduce((acc, s) => acc + s.activeContacts24h, 0) * 0.72,
        ),
        activeContacts7d: Math.round(
          active.reduce((acc, s) => acc + s.activeContacts7d, 0) * 0.68,
        ),
      },
      streams: active,
    };
    return portfolio as T;
  }
  if (clean === "/v1/admin/streams") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as {
        name?: string;
        slug?: string;
        description?: string | null;
        kind?: StreamKind;
        origins?: string[];
        color?: string;
      };
      const nowIso = new Date().toISOString();
      const created: StreamOverviewItem = {
        id: `str_${Date.now()}`,
        slug: (b.slug ?? "new-stream").trim().toLowerCase(),
        name: (b.name ?? "New Stream").trim(),
        description: b.description ?? null,
        kind: b.kind ?? "web",
        origins: b.origins ?? [],
        color: b.color ?? "#f64838",
        lastEventAt: null,
        archivedAt: null,
        health: "waiting",
        createdAt: nowIso,
        updatedAt: nowIso,
        events24h: 0,
        events7d: 0,
        activeContacts24h: 0,
        activeContacts7d: 0,
        keyCount: 0,
      };
      state.streams.unshift(created);
      return { stream: created } as T;
    }
    const items: StreamItem[] = state.streams.filter((s) => !s.archivedAt);
    return { streams: items } as T;
  }
  const streamKeyMatch = clean.match(/^\/v1\/admin\/streams\/([^/]+)\/key$/);
  if (streamKeyMatch?.[1] && m === "POST") {
    const id = decodeURIComponent(streamKeyMatch[1]);
    const s = state.streams.find((x) => x.id === id);
    const b = (body ?? {}) as { name?: string; publishable?: boolean };
    const pub = b.publishable !== false;
    if (s) s.keyCount += 1;
    const rawKey = `${pub ? "pk_live_" : "hsk_"}demo_${Date.now().toString(36)}`;
    return {
      id: `key_${Date.now()}`,
      name: b.name ?? `${s?.name ?? "Stream"} (${pub ? "browser" : "server"})`,
      key: rawKey,
      keyPrefix: rawKey.slice(0, 12),
      streamId: id,
      publishable: pub,
      allowedOrigins: pub ? (s?.origins ?? []) : null,
      createdAt: new Date().toISOString(),
    } as T;
  }
  const streamItemMatch = clean.match(/^\/v1\/admin\/streams\/([^/]+)$/);
  if (streamItemMatch?.[1]) {
    const id = decodeURIComponent(streamItemMatch[1]);
    const s = state.streams.find((x) => x.id === id);
    if (m === "PATCH" && s && body && typeof body === "object") {
      const b = body as Partial<StreamItem>;
      if (b.name !== undefined) s.name = b.name;
      if (b.slug !== undefined) s.slug = b.slug;
      if (b.description !== undefined) s.description = b.description;
      if (b.kind !== undefined) s.kind = b.kind;
      if (b.origins !== undefined) s.origins = b.origins;
      if (b.color !== undefined) s.color = b.color;
      s.updatedAt = new Date().toISOString();
      return { stream: s } as T;
    }
    if (m === "DELETE" && s) {
      s.archivedAt = new Date().toISOString();
      return { archived: true, stream: s } as T;
    }
    return { stream: s ?? state.streams[0] } as T;
  }

  // Overview
  if (clean === "/v1/admin/metrics/overview") {
    const streamId =
      typeof query?.streamId === "string" ? query.streamId : null;
    const scoped = streamId
      ? state.streams.find((s) => s.id === streamId)
      : undefined;
    const overview: OverviewMetrics = {
      totalContacts: scoped
        ? scoped.activeContacts7d
        : 4820 + (state.contacts.length - 6),
      activeJourneys: state.journeys.filter((j) => j.enabled).length,
      emailsSent24h: 1842,
      emailsSent7d: 12490,
      emailsSent30d: 48620,
      bounceRate30d: 0.0042,
      unsubscribeRate: 0.0031,
    };
    return overview as T;
  }

  // Deliverability metrics (Gmail/Yahoo bulk-sender thresholds)
  if (clean === "/v1/admin/metrics/deliverability") {
    const rawDays = Number(query?.days ?? 30);
    const windowDays = Number.isFinite(rawDays)
      ? Math.min(90, Math.max(1, Math.trunc(rawDays)))
      : 30;
    const round6 = (num: number, denom: number) =>
      denom > 0 ? Math.round((num / denom) * 1_000_000) / 1_000_000 : 0;

    // Deterministic 90-day daily pool (~1,620 sends/day, ~0.40% bounce, ~0.04% complaint)
    const buildDaily = (nDays: number): DeliverabilityDailyPoint[] => {
      const points: DeliverabilityDailyPoint[] = [];
      for (let offset = nDays - 1; offset >= 0; offset--) {
        const seed = (offset * 17 + 11) % 13;
        const sent = 1480 + seed * 24;
        const bounced = 5 + (seed % 4); // ~0.40%
        const complained = offset % 3 === 1 ? 1 : 0; // ~0.02%–0.06% avg ~0.04%
        const delivered = sent - bounced;
        points.push({
          date: dayIso(offset),
          sent,
          delivered,
          bounced,
          complained,
          bounceRate: round6(bounced, sent),
          complaintRate: round6(complained, sent),
        });
      }
      return points;
    };

    const daily = buildDaily(windowDays);
    const daily7d = buildDaily(7);

    const summarize = (
      pts: DeliverabilityDailyPoint[],
      unsubCount: number,
    ): DeliverabilitySummary => {
      const sent = pts.reduce((a, p) => a + p.sent, 0);
      const delivered = pts.reduce((a, p) => a + p.delivered, 0);
      const bounced = pts.reduce((a, p) => a + p.bounced, 0);
      const complained = pts.reduce((a, p) => a + p.complained, 0);
      const bounceRate = round6(bounced, sent);
      const complaintRate = round6(complained, sent);
      const deliveryRate = round6(delivered, sent);
      return {
        sent,
        delivered,
        bounced,
        complained,
        unsubscribed: unsubCount,
        suppressed: state.suppressions.length,
        deliveryRate,
        bounceRate,
        complaintRate,
        status: "healthy",
        bounceStatus: "healthy",
        complaintStatus: "healthy",
      };
    };

    const scale = windowDays / 30;
    const rawTemplates: Array<{
      templateKey: string;
      sent30: number;
      bounced30: number;
      complained30: number;
    }> = [
      {
        templateKey: "marketing-product-update",
        sent30: 14200,
        bounced30: 78,
        complained30: 9,
      },
      {
        templateKey: "trial-upgrade-nudge",
        sent30: 11850,
        bounced30: 52,
        complained30: 5,
      },
      {
        templateKey: "activation-quickstart",
        sent30: 10940,
        bounced30: 36,
        complained30: 3,
      },
      {
        templateKey: "team-invite-reminder",
        sent30: 6810,
        bounced30: 20,
        complained30: 1,
      },
      {
        templateKey: "billing-receipt",
        sent30: 4820,
        bounced30: 9,
        complained30: 0,
      },
    ];

    const templates: DeliverabilityTemplateRow[] = rawTemplates.map((t) => {
      const sent = Math.max(10, Math.round(t.sent30 * scale));
      const bounced = Math.round(t.bounced30 * scale);
      const complained = Math.round(t.complained30 * scale);
      const delivered = Math.max(0, sent - bounced);
      return {
        templateKey: t.templateKey,
        sent,
        delivered,
        bounced,
        complained,
        bounceRate: round6(bounced, sent),
        complaintRate: round6(complained, sent),
        status: "healthy",
      };
    });

    const report: DeliverabilityReport = {
      windowDays,
      summary: summarize(daily, Math.max(4, Math.round(42 * scale))),
      rolling7d: summarize(daily7d, 11),
      thresholds: {
        complaintTarget: 0.001,
        complaintCeiling: 0.003,
        bounceWarning: 0.02,
        bounceCritical: 0.05,
        minSampleSize: 10,
      },
      daily,
      templates,
    };
    return report as T;
  }

  // Readiness
  if (clean === "/v1/admin/readiness") {
    const readiness: Readiness = {
      ready: true,
      doneCount: 5,
      totalCount: 5,
      checks: [
        {
          id: "database",
          label: "PostgreSQL & migrations",
          status: "ok",
          detail: "All 73 engine migrations applied",
        },
        {
          id: "hatchet",
          label: "Durable execution worker",
          status: "ok",
          detail: "Worker healthy · 5 journeys registered",
        },
        {
          id: "email",
          label: "Email provider (Resend)",
          status: "ok",
          detail: "mail.forgeline.dev verified (SPF + DKIM + DMARC)",
        },
        {
          id: "tracking",
          label: "First-party open & click tracking",
          status: "ok",
          detail: "Rewriting links through api.forgeline.dev/v1/t/*",
        },
        {
          id: "analytics",
          label: "PostHog identity sync",
          status: "ok",
          detail: "Bidirectional events & person properties connected",
        },
      ],
    };
    return readiness as T;
  }

  // Domain
  if (clean.startsWith("/v1/admin/domain")) {
    const domain: EngineDomainStatus = {
      domain: "mail.forgeline.dev",
      providerId: "resend",
      supported: true,
      returnPathSupported: true,
      status: {
        domain: "mail.forgeline.dev",
        state: "verified",
        providerId: "resend",
        checkedAt: isoAgo(15),
        records: [
          {
            type: "TXT",
            name: "resend._domainkey.mail.forgeline.dev",
            value: "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQ...",
            purpose: "dkim",
            status: "verified",
          },
          {
            type: "TXT",
            name: "send.mail.forgeline.dev",
            value: "v=spf1 include:amazonses.com ~all",
            purpose: "spf",
            status: "verified",
          },
          {
            type: "MX",
            name: "send.mail.forgeline.dev",
            value: "feedback-smtp.us-east-1.amazonses.com",
            priority: 10,
            purpose: "return_path",
            status: "verified",
          },
        ],
      },
      testMode: {
        active: false,
        reason: null,
        redirectTo: null,
        fromOverride: null,
      },
    };
    if (clean === "/v1/admin/domain/return-path") {
      return {
        returnPath: {
          enabled: true,
          mailFromDomain: "send.mail.forgeline.dev",
        },
        status: domain,
      } as T;
    }
    return domain as T;
  }

  // Impact & attribution
  if (clean === "/v1/admin/impact/overview") {
    return buildImpactOverview(Number(query?.days ?? 90)) as T;
  }
  if (clean === "/v1/admin/attribution") {
    const groupBy = String(query?.groupBy ?? "channel");
    const rows: AttributionRow[] = [
      {
        model: "timeDecay",
        key: groupBy === "journey" ? "activation-welcome" : "email",
        label:
          groupBy === "journey"
            ? "Activation — Welcome Series"
            : "Lifecycle Email",
        channel: "email",
        currency: "USD",
        value: 84210,
        conversions: 542,
        touches: 2140,
      },
      {
        model: "timeDecay",
        key: groupBy === "journey" ? "conversion-trial-upgrade" : "in_app",
        label:
          groupBy === "journey"
            ? "Conversion — Trial to Paid"
            : "In-App Feed & Banners",
        channel: "in_app",
        currency: "USD",
        value: 38940,
        conversions: 248,
        touches: 1120,
      },
      {
        model: "timeDecay",
        key: groupBy === "journey" ? "churn-prevention" : "referral",
        label: groupBy === "journey" ? "Churn — Payment Recovery" : "Referrals",
        channel: "referral",
        currency: "USD",
        value: 22180,
        conversions: 134,
        touches: 486,
      },
    ];
    return {
      days: Number(query?.days ?? 90),
      groupBy,
      rows,
      totals: [
        {
          currency: "USD",
          value: 162400,
          conversions: 1020,
          attributedValue: 145330,
          attributedConversions: 924,
        },
      ],
      overlap: [
        {
          currency: "USD",
          conversions: 924,
          multiScopeConversions: 312,
          value: 145330,
          scopeSummedValue: 194800,
        },
      ],
      influenced: rows.map((r) => ({
        key: r.key ?? "email",
        label: r.label,
        currency: r.currency,
        conversions: r.conversions,
        value: r.value,
      })),
    } as T;
  }
  if (clean === "/v1/admin/conversions/stats") {
    const stats: ConversionsStats = {
      definitions: [
        {
          definitionId: "revenue",
          count30d: 342,
          countLifetime: 1840,
          lastFiredAt: isoAgo(14),
        },
        {
          definitionId: "workspace_activated",
          count30d: 814,
          countLifetime: 4120,
          lastFiredAt: isoAgo(8),
        },
      ],
      destinations: [
        { destinationId: "posthog", pending: 0, delivered: 5960, failed: 0 },
        { destinationId: "meta-capi", pending: 0, delivered: 1840, failed: 2 },
      ],
    };
    return stats as T;
  }
  if (clean === "/v1/admin/conversions/timing") {
    const timing: ConversionTiming = {
      definitionId: String(query?.definitionId ?? "revenue"),
      anchor: {
        type: (query?.anchorType === "event" ? "event" : "journey") as
          | "journey"
          | "event",
        id: String(query?.anchorId ?? "activation-welcome"),
      },
      days: Number(query?.days ?? 90),
      anchored: 2682,
      converted: 429,
      rate: 0.16,
      convertedWithin: { d1: 68, d7: 234, d14: 368, d30: 429 },
      medianDays: 5.4,
      p90Days: 16.2,
      correlational: true,
    };
    return timing as T;
  }
  if (clean === "/v1/admin/conversions") {
    const conversions: ConversionRow[] = [
      {
        id: "cnv_01",
        definitionId: "revenue",
        contactId: "cnt_01",
        contactEmail: "maya@linearforge.dev",
        value: 149,
        currency: "USD",
        occurredAt: isoAgo(14),
        dispatches: [
          {
            destinationId: "posthog",
            status: "delivered",
            attempts: 1,
            lastError: null,
            deliveredAt: isoAgo(14),
          },
        ],
      },
    ];
    return {
      conversions,
      total: conversions.length,
      limit: 50,
      offset: 0,
    } as T;
  }

  // Journeys
  if (clean === "/v1/admin/metrics/journeys") {
    const metrics: JourneyMetric[] = state.journeys.map((j) => {
      const enrolled =
        j.counts.active +
        j.counts.waiting +
        j.counts.completed +
        j.counts.failed +
        j.counts.exited;
      return {
        journeyId: j.id,
        name: j.name,
        enrolled,
        completed: j.counts.completed,
        failed: j.counts.failed,
        exited: j.counts.exited,
        active: j.counts.active + j.counts.waiting,
        completionRate: enrolled ? j.counts.completed / enrolled : 0,
        avgDurationSecs: 86400 * 4.2,
      };
    });
    return { journeys: metrics } as T;
  }
  const journeyMetricMatch = clean.match(
    /^\/v1\/admin\/metrics\/journeys\/([^/]+)$/,
  );
  if (journeyMetricMatch) {
    const id = decodeURIComponent(journeyMetricMatch[1]!);
    const j = state.journeys.find((x) => x.id === id) ?? state.journeys[0]!;
    const enrolled =
      j.counts.active + j.counts.waiting + j.counts.completed + j.counts.exited;
    const funnel: JourneyFunnel = {
      journeyId: j.id,
      enrolled,
      emailSent: Math.round(enrolled * 0.94),
      emailOpened: Math.round(enrolled * 0.62),
      emailClicked: Math.round(enrolled * 0.28),
      completed: j.counts.completed,
      failed: j.counts.failed,
      exited: j.counts.exited,
    };
    return funnel as T;
  }
  if (clean === "/v1/admin/journeys") {
    return {
      journeys: state.journeys,
      total: state.journeys.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const journeyGraphMatch = clean.match(
    /^\/v1\/admin\/journeys\/([^/]+)\/graph$/,
  );
  if (journeyGraphMatch) {
    return buildJourneyGraph(decodeURIComponent(journeyGraphMatch[1]!)) as T;
  }
  const journeyImpactMatch = clean.match(
    /^\/v1\/admin\/journeys\/([^/]+)\/impact$/,
  );
  if (journeyImpactMatch) {
    return buildJourneyImpact(decodeURIComponent(journeyImpactMatch[1]!)) as T;
  }
  const journeyTemplatesMatch = clean.match(
    /^\/v1\/admin\/journeys\/([^/]+)\/templates$/,
  );
  if (journeyTemplatesMatch) {
    const templates: JourneyTemplate[] = [
      {
        templateKey: "activation-quickstart",
        sent: 2682,
        opened: 1840,
        clicked: 786,
        lastSentAt: isoAgo(18),
      },
      {
        templateKey: "activation-nudge",
        sent: 1120,
        opened: 684,
        clicked: 279,
        lastSentAt: isoAgo(42),
      },
    ];
    return { templates } as T;
  }
  const journeyStateDetailMatch = clean.match(
    /^\/v1\/admin\/journeys\/([^/]+)\/states\/([^/]+)$/,
  );
  if (journeyStateDetailMatch) {
    const jid = decodeURIComponent(journeyStateDetailMatch[1]!);
    const sid = decodeURIComponent(journeyStateDetailMatch[2]!);
    const st: JourneyState = {
      id: sid,
      userId: "usr_maya_01",
      userEmail: "maya@linearforge.dev",
      journeyId: jid,
      currentNodeId: "completed",
      status: "completed",
      hatchetRunId: "hat_run_9f812a",
      context: { __variants__: { "welcome-subject": "outcome" } },
      errorMessage: null,
      entryCount: 1,
      completedAt: isoAgo(120),
      exitedAt: null,
      createdAt: isoAgo(60 * 24 * 4),
      updatedAt: isoAgo(120),
    };
    return {
      state: st,
      logs: [
        {
          id: "jlog_1",
          fromNodeId: null,
          toNodeId: "send_1",
          action: "enrolled",
          detail: { event: "user.created" },
          createdAt: isoAgo(60 * 24 * 4),
        },
        {
          id: "jlog_2",
          fromNodeId: "send_1",
          toNodeId: "wait_1",
          action: "sleeping",
          detail: { label: "post-welcome", duration: "2d" },
          createdAt: isoAgo(60 * 24 * 4 - 1),
        },
        {
          id: "jlog_3",
          fromNodeId: "wait_1",
          toNodeId: "completed",
          action: "completed",
          detail: {},
          createdAt: isoAgo(120),
        },
      ],
    } as T;
  }
  const journeyStatesMatch = clean.match(
    /^\/v1\/admin\/journeys\/([^/]+)\/states$/,
  );
  if (journeyStatesMatch) {
    const jid = decodeURIComponent(journeyStatesMatch[1]!);
    const states: JourneyState[] = [
      {
        id: "jst_01",
        userId: "usr_maya_01",
        userEmail: "maya@linearforge.dev",
        journeyId: jid,
        currentNodeId: "completed",
        status: "completed",
        hatchetRunId: "hat_run_01",
        context: { __variants__: { "welcome-subject": "outcome" } },
        errorMessage: null,
        entryCount: 1,
        completedAt: isoAgo(120),
        exitedAt: null,
        createdAt: isoAgo(60 * 24 * 4),
        updatedAt: isoAgo(120),
      },
      {
        id: "jst_02",
        userId: "usr_sam_02",
        userEmail: "sam@parcelgrid.io",
        journeyId: jid,
        currentNodeId: "post-welcome",
        status: "waiting",
        hatchetRunId: "hat_run_02",
        context: { __variants__: { "welcome-subject": "setup" } },
        errorMessage: null,
        entryCount: 1,
        completedAt: null,
        exitedAt: null,
        createdAt: isoAgo(360),
        updatedAt: isoAgo(360),
      },
    ];
    return { states, total: states.length, limit: 50, offset: 0 } as T;
  }
  const journeyMatch = clean.match(/^\/v1\/admin\/journeys\/([^/]+)$/);
  if (journeyMatch) {
    const id = decodeURIComponent(journeyMatch[1]!);
    const j = state.journeys.find((x) => x.id === id) ?? state.journeys[0]!;
    if (m === "PUT" && body && typeof body === "object" && "enabled" in body) {
      j.enabled = Boolean((body as { enabled: unknown }).enabled);
      return {
        journey: {
          id: j.id,
          name: j.name,
          enabled: j.enabled,
          updatedAt: new Date().toISOString(),
        },
      } as T;
    }
    const detail: JourneyDetail = {
      ...j,
      exitOn: [{ event: "user.deleted" }],
      suppress: { hours: 12 },
      recentStates: [
        {
          id: "jst_01",
          userId: "usr_maya_01",
          userEmail: "maya@linearforge.dev",
          journeyId: j.id,
          currentNodeId: "completed",
          status: "completed",
          hatchetRunId: "hat_run_01",
          context: {},
          errorMessage: null,
          entryCount: 1,
          completedAt: isoAgo(120),
          exitedAt: null,
          createdAt: isoAgo(60 * 24 * 4),
          updatedAt: isoAgo(120),
        },
      ],
    };
    return { journey: detail } as T;
  }

  // Blueprints
  if (clean === "/v1/admin/blueprints/validate" && m === "POST") {
    const graph = (body as { graph?: unknown } | undefined)?.graph;
    return validateDemoBlueprintGraph(graph) as T;
  }
  if (clean === "/v1/admin/blueprints") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as CreateBlueprintBody;
      const now = new Date().toISOString();
      const id = b.graph?.journeyId || `bp_${Date.now()}`;
      const graph: JourneyGraph = { ...b.graph, journeyId: id };
      const item: BlueprintListItem = {
        id,
        name: b.name,
        description: b.description ?? null,
        status: b.status ?? "draft",
        version: 1,
        triggerEvent: b.triggerEvent,
        triggerWhere: b.triggerWhere ?? null,
        entryLimit: b.entryLimit,
        entryPeriod: b.entryPeriod ?? null,
        exitOn: b.exitOn ?? null,
        suppress: b.suppress ?? {},
        source: b.source ?? "studio",
        createdBy: b.createdBy ?? "demo@forgeline.dev",
        promotedAt: null,
        promotedToJourneyId: null,
        createdAt: now,
        updatedAt: now,
        counts: { active: 0, waiting: 0, completed: 0, failed: 0, exited: 0 },
      };
      state.blueprints.unshift(item);
      state.blueprintGraphs[id] = graph;
      const serialized: SerializedBlueprint = { ...item, graph };
      return { blueprint: serialized } as T;
    }
    return {
      blueprints: state.blueprints,
      total: state.blueprints.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const bpActionMatch = clean.match(
    /^\/v1\/admin\/blueprints\/([^/]+)\/(enable|disable|graph|promote)$/,
  );
  if (bpActionMatch) {
    const id = decodeURIComponent(bpActionMatch[1]!);
    const action = bpActionMatch[2]!;
    if (action === "graph") {
      const stored = state.blueprintGraphs[id];
      if (stored) {
        return buildBlueprintGraphResponse(stored) as T;
      }
      return buildJourneyGraph(id) as T;
    }
    const bp =
      state.blueprints.find((b) => b.id === id) ?? state.blueprints[0]!;
    const graph =
      state.blueprintGraphs[bp.id] ?? buildJourneyGraph(bp.id).graph;
    if (action === "promote") {
      const journeyId =
        (body as { journeyId?: string } | undefined)?.journeyId ?? bp.id;
      bp.status = "disabled";
      bp.promotedAt = new Date().toISOString();
      bp.promotedToJourneyId = journeyId;
      bp.updatedAt = bp.promotedAt;
      return { blueprint: { ...bp, graph } } as T;
    }
    bp.status = action === "enable" ? "enabled" : "disabled";
    bp.updatedAt = new Date().toISOString();
    return {
      blueprint: { ...bp, graph },
    } as T;
  }
  const bpMatch = clean.match(/^\/v1\/admin\/blueprints\/([^/]+)$/);
  if (bpMatch) {
    const id = decodeURIComponent(bpMatch[1]!);
    const bp =
      state.blueprints.find((b) => b.id === id) ?? state.blueprints[0]!;
    if (m === "PATCH" && body && typeof body === "object") {
      const patch = body as UpdateBlueprintBody;
      if (patch.name !== undefined) bp.name = patch.name;
      if (patch.description !== undefined) bp.description = patch.description;
      if (patch.triggerEvent !== undefined)
        bp.triggerEvent = patch.triggerEvent;
      if (patch.triggerWhere !== undefined)
        bp.triggerWhere = patch.triggerWhere;
      if (patch.entryLimit !== undefined) bp.entryLimit = patch.entryLimit;
      if (patch.entryPeriod !== undefined) bp.entryPeriod = patch.entryPeriod;
      if (patch.exitOn !== undefined) bp.exitOn = patch.exitOn;
      if (patch.suppress !== undefined) bp.suppress = patch.suppress;
      if (patch.graph !== undefined) {
        state.blueprintGraphs[bp.id] = { ...patch.graph, journeyId: bp.id };
        bp.version += 1;
      }
      bp.updatedAt = new Date().toISOString();
      const graph =
        state.blueprintGraphs[bp.id] ?? buildJourneyGraph(bp.id).graph;
      return { blueprint: { ...bp, graph } } as T;
    }
    const detail: BlueprintDetail = { ...bp, recentStates: [] };
    return { blueprint: detail } as T;
  }

  // Buckets
  if (clean === "/v1/admin/metrics/buckets") {
    const buckets: BucketMetric[] = state.buckets.map((b) => ({
      bucketId: b.id,
      name: b.name,
      size: b.counts.active,
      entered: b.counts.active + b.counts.left,
      left: b.counts.left,
      avgDwellSecs: 86400 * 6.5,
    }));
    return { buckets } as T;
  }
  const bucketTrendMatch = clean.match(
    /^\/v1\/admin\/metrics\/buckets\/([^/]+)$/,
  );
  if (bucketTrendMatch) {
    const id = decodeURIComponent(bucketTrendMatch[1]!);
    const b = state.buckets.find((x) => x.id === id) ?? state.buckets[0]!;
    return {
      bucketId: b.id,
      size: b.counts.active,
      points: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
        date: dayIso(d),
        entered: 12 + i * 3,
        left: 6 + (i % 3),
      })),
    } as T;
  }
  if (clean === "/v1/admin/buckets") {
    return {
      buckets: state.buckets,
      total: state.buckets.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const bucketMembersMatch = clean.match(
    /^\/v1\/admin\/buckets\/([^/]+)\/members$/,
  );
  if (bucketMembersMatch) {
    const id = decodeURIComponent(bucketMembersMatch[1]!);
    const members = state.contacts.slice(0, 4).map((c, idx) => ({
      id: `bm_${idx}`,
      userId: c.externalId ?? c.id,
      userEmail: c.email,
      bucketId: id,
      status: "active",
      enteredAt: isoAgo(60 * (idx + 2)),
      leftAt: null,
      expiresAt: null,
      lastEvaluatedAt: isoAgo(15),
      entryCount: 1,
      source: "ingest",
      context: {},
      createdAt: isoAgo(60 * (idx + 2)),
      updatedAt: isoAgo(15),
    }));
    return { members, total: members.length, limit: 50, offset: 0 } as T;
  }
  const bucketMatch = clean.match(/^\/v1\/admin\/buckets\/([^/]+)$/);
  if (bucketMatch) {
    const id = decodeURIComponent(bucketMatch[1]!);
    const b = state.buckets.find((x) => x.id === id) ?? state.buckets[0]!;
    if (
      m === "PATCH" &&
      body &&
      typeof body === "object" &&
      "enabled" in body
    ) {
      b.enabled = Boolean((body as { enabled: unknown }).enabled);
      return {
        bucket: {
          id: b.id,
          name: b.name,
          enabled: b.enabled,
          updatedAt: new Date().toISOString(),
        },
      } as T;
    }
    const detail: BucketDetail = {
      ...b,
      fastExpiry: true,
      syncToPostHog: true,
      feedsJourneys:
        b.id === "went-dormant"
          ? [
              {
                id: "reactivation-dormancy",
                name: "Reactivation — Dormant Teams",
                trigger: "bucket:entered:went-dormant",
                sourceBucketId: "went-dormant",
                owned: true,
              },
            ]
          : [],
      recentMembers: [],
    };
    return { bucket: detail } as T;
  }

  // Emails & templates
  if (clean === "/v1/admin/emails") {
    let list = [...state.emails];
    if (query?.status) {
      list = list.filter((e) => e.status === String(query.status));
    }
    if (query?.toEmail) {
      const q = String(query.toEmail).toLowerCase();
      list = list.filter((e) => e.toEmail.toLowerCase().includes(q));
    }
    if (query?.journeyId) {
      list = list.filter((e) => e.journeyId === String(query.journeyId));
    }
    if (query?.templateKey) {
      list = list.filter((e) => e.templateKey === String(query.templateKey));
    }
    return {
      emails: list,
      total: list.length,
      limit: Number(query?.limit ?? 50),
      offset: Number(query?.offset ?? 0),
    } as T;
  }
  const emailResendMatch = clean.match(
    /^\/v1\/admin\/emails\/([^/]+)\/resend$/,
  );
  if (emailResendMatch) {
    return { emailId: `eml_resend_${Date.now()}`, status: "sent" } as T;
  }
  const emailMatch = clean.match(/^\/v1\/admin\/emails\/([^/]+)$/);
  if (emailMatch) {
    const id = decodeURIComponent(emailMatch[1]!);
    const email = state.emails.find((e) => e.id === id) ?? state.emails[0]!;
    const detail: EmailDetail = {
      email,
      events: [
        { type: "sent", timestamp: email.sentAt ?? email.createdAt },
        ...(email.deliveredAt
          ? [{ type: "delivered", timestamp: email.deliveredAt }]
          : []),
        ...(email.openedAt
          ? [{ type: "opened", timestamp: email.openedAt }]
          : []),
        ...(email.clickedAt
          ? [
              {
                type: "clicked",
                timestamp: email.clickedAt,
                url: "https://forgeline.dev/app",
                ipAddress: "203.0.113.14",
              },
            ]
          : []),
      ],
      trackedLinks: email.clickedAt
        ? [
            {
              id: "tl_demo_1",
              originalUrl: "https://forgeline.dev/app",
              clickCount: 2,
              clicks: [
                {
                  id: "c_1",
                  clickedAt: email.clickedAt,
                  ipAddress: "203.0.113.14",
                  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)",
                },
              ],
            },
          ]
        : [],
      journeyContext: email.journeyId
        ? {
            journeyId: email.journeyId,
            userId: email.userId ?? "usr_maya_01",
            status: "completed",
            currentNodeId: "completed",
          }
        : null,
    };
    return detail as T;
  }
  if (clean === "/v1/admin/templates" && method === "GET") {
    const seen = new Set<string>();
    const templates: TemplateCatalogEntry[] = TEMPLATE_CATALOG.map((entry) => {
      seen.add(entry.key);
      const override = state.studioTemplates.get(entry.key);
      if (override) {
        return {
          key: entry.key,
          name: override.name,
          defaultSubject: override.subject,
          preheader: override.preheader,
          category: override.category,
          hasPreview: true,
          source: "override",
          updatedAt: override.updatedAt,
        };
      }
      return {
        ...entry,
        name: entry.key,
        preheader: null,
        source: "code",
        updatedAt: null,
      };
    });
    for (const tpl of state.studioTemplates.values()) {
      if (seen.has(tpl.key)) continue;
      templates.push({
        key: tpl.key,
        name: tpl.name,
        defaultSubject: tpl.subject,
        preheader: tpl.preheader,
        category: tpl.category,
        hasPreview: true,
        source: "studio",
        updatedAt: tpl.updatedAt,
      });
    }
    return { templates } as T;
  }
  if (clean === "/v1/admin/templates" && method === "POST") {
    const b = (body ?? {}) as {
      key: string;
      name: string;
      subject: string;
      preheader?: string | null;
      category?: string | null;
      bodyHtml: string;
      bodyText?: string | null;
      exampleProps?: Record<string, unknown>;
    };
    const nowIso = new Date().toISOString();
    const isCode = TEMPLATE_CATALOG.some((t) => t.key === b.key);
    const created: TemplateDetail = {
      id: `tpl_${Date.now()}`,
      key: b.key,
      name: b.name,
      subject: b.subject,
      preheader: b.preheader ?? null,
      category: b.category ?? null,
      bodyHtml: b.bodyHtml,
      bodyText: b.bodyText ?? null,
      exampleProps: b.exampleProps ?? {},
      source: isCode ? "override" : "studio",
      hasCodeDefault: isCode,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.studioTemplates.set(b.key, created);
    return { template: created } as T;
  }
  const tplPreviewMatch = clean.match(
    /^\/v1\/admin\/templates\/([^/]+)\/preview$/,
  );
  if (tplPreviewMatch) {
    const key = decodeURIComponent(tplPreviewMatch[1] ?? "");
    const studioTpl = state.studioTemplates.get(key);
    if (studioTpl) {
      const mergedProps: Record<string, unknown> = {
        name: "Maya",
        unsubscribeUrl: "https://example.com/unsubscribe?preview=1",
        ...studioTpl.exampleProps,
      };
      const html = demoInterpolate(studioTpl.bodyHtml, mergedProps, true);
      const text =
        studioTpl.bodyText && studioTpl.bodyText.trim().length > 0
          ? demoInterpolate(studioTpl.bodyText, mergedProps, false)
          : demoHtmlToText(html);
      const preview: TemplatePreview = {
        key: studioTpl.key,
        subject: demoInterpolate(studioTpl.subject, mergedProps, false),
        category: studioTpl.category,
        preview: studioTpl.preheader
          ? demoInterpolate(studioTpl.preheader, mergedProps, false)
          : null,
        html,
        text,
        source: studioTpl.source,
      };
      return preview as T;
    }
    return buildTemplatePreview(key) as T;
  }
  const tplTestMatch = clean.match(
    /^\/v1\/admin\/templates\/([^/]+)\/send-test$/,
  );
  if (tplTestMatch) {
    return { status: "sent", emailSendId: `eml_test_${Date.now()}` } as T;
  }
  const tplDetailMatch = clean.match(/^\/v1\/admin\/templates\/([^/]+)$/);
  if (tplDetailMatch) {
    const key = decodeURIComponent(tplDetailMatch[1] ?? "");
    const isCode = TEMPLATE_CATALOG.some((t) => t.key === key);
    if (method === "GET") {
      const studioTpl = state.studioTemplates.get(key);
      if (studioTpl) {
        return { template: studioTpl } as T;
      }
      const codePreview = buildTemplatePreview(key);
      const detail: TemplateDetail = {
        id: null,
        key,
        name: key,
        subject: codePreview.subject,
        preheader: codePreview.preview,
        category: codePreview.category,
        bodyHtml: codePreview.html,
        bodyText: codePreview.text,
        exampleProps: { name: "Maya" },
        source: "code",
        hasCodeDefault: isCode,
        createdAt: null,
        updatedAt: null,
      };
      return { template: detail } as T;
    }
    if (method === "PATCH") {
      const existing = state.studioTemplates.get(key);
      if (existing) {
        const b = (body ?? {}) as Partial<TemplateDetail>;
        const updated: TemplateDetail = {
          ...existing,
          ...(b.name !== undefined ? { name: b.name } : {}),
          ...(b.subject !== undefined ? { subject: b.subject } : {}),
          ...(b.preheader !== undefined ? { preheader: b.preheader } : {}),
          ...(b.category !== undefined ? { category: b.category } : {}),
          ...(b.bodyHtml !== undefined ? { bodyHtml: b.bodyHtml } : {}),
          ...(b.bodyText !== undefined ? { bodyText: b.bodyText } : {}),
          ...(b.exampleProps !== undefined
            ? { exampleProps: b.exampleProps }
            : {}),
          updatedAt: new Date().toISOString(),
        };
        state.studioTemplates.set(key, updated);
        return { template: updated } as T;
      }
    }
    if (method === "DELETE") {
      state.studioTemplates.delete(key);
      return { deleted: true, revertedToCode: isCode, key } as T;
    }
  }
  const tplReportMatch = clean.match(
    /^\/v1\/admin\/reporting\/templates\/([^/]+)$/,
  );
  if (tplReportMatch) {
    const key = decodeURIComponent(tplReportMatch[1]!);
    const report: TemplateReport = {
      templateKey: key,
      window: { from: dayIso(30), to: dayIso(0) },
      totals: {
        sent: 2682,
        delivered: 2668,
        opened: 1840,
        clicked: 786,
        bounced: 11,
        complained: 1,
        deliveryRate: 0.9948,
        openRate: 0.6897,
        clickRate: 0.2946,
        clickToDeliveryRate: 0.2946,
      },
      series: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
        date: dayIso(d),
        sent: 340 + i * 18,
        delivered: 338 + i * 18,
        opened: 224 + i * 14,
        clicked: 94 + i * 8,
        bounced: 1,
      })),
    };
    return report as T;
  }

  // Identity merge
  if (clean === "/v1/admin/identity/merge" && m === "POST") {
    const payload = (body ?? {}) as {
      primaryContactId?: string;
      duplicateContactId?: string;
    };
    const primary = state.contacts.find(
      (c) => c.id === payload.primaryContactId,
    );
    const duplicate = state.contacts.find(
      (c) => c.id === payload.duplicateContactId,
    );
    if (!primary || !duplicate || primary.id === duplicate.id) {
      throw Object.assign(new Error("Invalid merge contacts"), { status: 400 });
    }
    const now = new Date().toISOString();
    primary.email = primary.email ?? duplicate.email;
    primary.externalId = primary.externalId ?? duplicate.externalId;
    primary.properties = {
      ...duplicate.properties,
      ...primary.properties,
    };
    primary.updatedAt = now;
    primary.lastSeenAt = now;
    // Transfer group memberships from duplicate to primary
    for (const g of state.groups) {
      const dupIdx = g.recentMembers.findIndex(
        (mem) => mem.contactId === duplicate.id,
      );
      if (dupIdx !== -1) {
        const [dupMember] = g.recentMembers.splice(dupIdx, 1);
        const alreadyIn = g.recentMembers.some(
          (mem) => mem.contactId === primary.id,
        );
        if (alreadyIn) {
          g.memberCount = Math.max(0, g.memberCount - 1);
        } else if (dupMember) {
          g.recentMembers.unshift({
            contactId: primary.id,
            email: primary.email,
            externalId: primary.externalId,
            role: dupMember.role,
            joinedAt: dupMember.joinedAt,
          });
        }
      }
    }
    state.contacts = state.contacts.filter((c) => c.id !== duplicate.id);
    state.preferences.delete(duplicate.id);
    return { contact: primary, merged: true } as T;
  }

  // Studio Dynamic Segments
  if (clean === "/v1/admin/segments" && method === "GET") {
    return {
      segments: state.segments.filter((s) => s.archivedAt === null),
    } as T;
  }
  if (clean === "/v1/admin/segments" && method === "POST") {
    const b = (body ?? {}) as {
      id: string;
      name: string;
      description?: string | null;
      enabled?: boolean;
      targeting: FlagTargeting | FlagTargetingCondition[];
    };
    const nowIso = new Date().toISOString();
    const segment: StudioSegment = {
      id: b.id,
      name: b.name,
      description: b.description ?? null,
      enabled: b.enabled ?? true,
      targeting: b.targeting ?? [],
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const idx = state.segments.findIndex((s) => s.id === b.id);
    if (idx >= 0) {
      state.segments[idx] = segment;
    } else {
      state.segments.unshift(segment);
    }
    return { segment } as T;
  }
  const segmentMembersMatch = clean.match(
    /^\/v1\/admin\/segments\/([^/]+)\/members$/,
  );
  if (segmentMembersMatch) {
    const id = decodeURIComponent(segmentMembersMatch[1] ?? "");
    const seg = state.segments.find((s) => s.id === id && !s.archivedAt);
    const limit = Number(query?.limit ?? 50);
    const offset = Number(query?.offset ?? 0);
    const matched = seg
      ? state.contacts.filter((c) => matchesDemoTargeting(c, seg.targeting))
      : [];
    const res: SegmentMembersResponse = {
      segmentId: id,
      members: matched.slice(offset, offset + limit).map((c) => ({
        contactId: c.id,
        externalId: c.externalId ?? null,
        anonymousId: null,
        email: c.email ?? null,
        properties: c.properties,
        updatedAt: c.lastSeenAt ?? c.firstSeenAt,
      })),
      total: matched.length,
      sampled: state.contacts.length,
      estimatedTotal: matched.length,
      limit,
      offset,
    };
    return res as T;
  }
  const segmentMatch = clean.match(/^\/v1\/admin\/segments\/([^/]+)$/);
  if (segmentMatch) {
    const id = decodeURIComponent(segmentMatch[1] ?? "");
    const seg = state.segments.find((s) => s.id === id && !s.archivedAt);
    if (method === "GET") {
      return { segment: seg } as T;
    }
    if (method === "PATCH" && seg) {
      const b = (body ?? {}) as Partial<StudioSegment>;
      if (b.name !== undefined) seg.name = b.name;
      if (b.description !== undefined) seg.description = b.description;
      if (b.enabled !== undefined) seg.enabled = b.enabled;
      if (b.targeting !== undefined) seg.targeting = b.targeting;
      seg.updatedAt = new Date().toISOString();
      return { segment: seg } as T;
    }
    if (method === "DELETE" && seg) {
      seg.archivedAt = new Date().toISOString();
      return { deleted: true, id } as T;
    }
  }

  // Contacts
  if (clean === "/v1/admin/contacts") {
    if (m === "POST") {
      const payload = (body ?? {}) as {
        email?: string;
        externalId?: string;
        properties?: Record<string, unknown>;
      };
      const email = payload.email?.trim().toLowerCase() || null;
      const externalId = payload.externalId?.trim() || null;
      if (!email && !externalId) {
        throw Object.assign(
          new Error("Provide at least one of externalId or email"),
          { status: 400 },
        );
      }
      const now = new Date().toISOString();
      const applyProps = (
        base: Record<string, unknown>,
        patch?: Record<string, unknown>,
      ) => {
        const next: Record<string, unknown> = { ...base };
        for (const [k, v] of Object.entries(patch ?? {})) {
          if (v === null || v === undefined) delete next[k];
          else next[k] = v;
        }
        return next;
      };
      const existing = state.contacts.find(
        (c) =>
          (externalId && c.externalId === externalId) ||
          (email && c.email?.toLowerCase() === email),
      );
      if (existing) {
        if (email && !existing.email) existing.email = email;
        if (externalId && !existing.externalId)
          existing.externalId = externalId;
        existing.properties = applyProps(
          existing.properties,
          payload.properties,
        );
        existing.lastSeenAt = now;
        existing.updatedAt = now;
        return { contact: existing } as T;
      }
      const created: Contact = {
        id: `cnt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        externalId,
        email,
        properties: applyProps({}, payload.properties),
        firstSeenAt: now,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      };
      state.contacts.unshift(created);
      return { contact: created } as T;
    }

    let list = [...state.contacts];
    if (query?.search) {
      const q = String(query.search).toLowerCase();
      list = list.filter(
        (c) =>
          (c.email ?? "").toLowerCase().includes(q) ||
          (c.externalId ?? "").toLowerCase().includes(q) ||
          JSON.stringify(c.properties).toLowerCase().includes(q),
      );
    }
    return {
      contacts: list,
      total: list.length,
      limit: Number(query?.limit ?? 50),
      offset: 0,
    } as T;
  }

  // Contacts bulk import
  if (clean === "/v1/admin/contacts/import" && m === "POST") {
    const b = (body ?? {}) as {
      format?: "csv" | "json";
      data?: string;
      fileName?: string;
    };
    const rawData = typeof b.data === "string" ? b.data.trim() : "";
    const nowIso = new Date().toISOString();
    const jobId = `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    type ParsedContactRow = {
      email?: string;
      externalId?: string;
      properties?: Record<string, unknown>;
    };

    const splitCsv = (line: string): string[] => {
      const cells: string[] = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === "," && !inQuotes) {
          cells.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };

    let rows: ParsedContactRow[] = [];
    let parseError: string | null = null;

    if (b.format === "json") {
      try {
        const parsed = JSON.parse(rawData);
        if (!Array.isArray(parsed)) {
          parseError = "JSON payload must be an array";
        } else {
          rows = parsed.map((item: Record<string, unknown>) => {
            const { email, externalId, phone, properties, ...rest } =
              item && typeof item === "object" ? item : {};
            const mergedProps: Record<string, unknown> = {
              ...(properties && typeof properties === "object"
                ? (properties as Record<string, unknown>)
                : {}),
              ...rest,
              ...(typeof phone === "string" && phone.trim()
                ? { phone: phone.trim() }
                : {}),
            };
            return {
              email:
                typeof email === "string" && email.trim()
                  ? email.trim().toLowerCase()
                  : undefined,
              externalId:
                typeof externalId === "string" && externalId.trim()
                  ? externalId.trim()
                  : undefined,
              properties:
                Object.keys(mergedProps).length > 0 ? mergedProps : undefined,
            };
          });
        }
      } catch (err) {
        parseError = `Parse error: ${err instanceof Error ? err.message : String(err)}`;
      }
    } else {
      const lines = rawData
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        parseError = "CSV is empty";
      } else {
        const headers = splitCsv(lines[0] ?? "");
        if (!headers.includes("email") && !headers.includes("externalId")) {
          parseError = "CSV must have an externalId or email column";
        } else {
          rows = lines.slice(1).map((line) => {
            const cols = splitCsv(line);
            const record: Record<string, string> = {};
            headers.forEach((h, idx) => {
              const val = cols[idx];
              if (h && val !== undefined && val !== "") {
                record[h] = val;
              }
            });
            const { email, externalId, ...rest } = record;
            return {
              email: email ? email.toLowerCase() : undefined,
              externalId: externalId || undefined,
              properties: Object.keys(rest).length > 0 ? rest : undefined,
            };
          });
        }
      }
    }

    if (parseError) {
      const failedJob: ContactImportJob = {
        id: jobId,
        status: "failed",
        totalRows: 0,
        processedRows: 0,
        failedRows: 0,
        errors: [{ row: 0, error: parseError }],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.contactImportJobs.set(jobId, failedJob);
      return { jobId, status: "failed" } as T;
    }

    let processedRows = 0;
    let failedRows = 0;
    const errors: Array<{ row: number; error: string }> = [];

    rows.forEach((row, idx) => {
      if (!row.email && !row.externalId) {
        failedRows++;
        errors.push({
          row: idx,
          error: "Row has neither externalId nor email",
        });
        return;
      }
      const existing = state.contacts.find(
        (c) =>
          (row.externalId && c.externalId === row.externalId) ||
          (row.email && c.email?.toLowerCase() === row.email),
      );
      if (existing) {
        if (row.email && !existing.email) existing.email = row.email;
        if (row.externalId && !existing.externalId) {
          existing.externalId = row.externalId;
        }
        if (row.properties) {
          existing.properties = { ...existing.properties, ...row.properties };
        }
        existing.lastSeenAt = nowIso;
        existing.updatedAt = nowIso;
      } else {
        state.contacts.unshift({
          id: `cnt_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          externalId: row.externalId ?? null,
          email: row.email ?? null,
          properties: row.properties ?? {},
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      processedRows++;
    });

    const status =
      rows.length > 0 && failedRows === rows.length ? "failed" : "completed";
    const job: ContactImportJob = {
      id: jobId,
      status,
      totalRows: rows.length,
      processedRows,
      failedRows,
      errors: errors.length > 0 ? errors : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.contactImportJobs.set(jobId, job);
    return { jobId, status } as T;
  }

  const contactImportJobMatch = clean.match(
    /^\/v1\/admin\/contacts\/import\/([^/]+)$/,
  );
  if (contactImportJobMatch && m === "GET") {
    const jobId = decodeURIComponent(contactImportJobMatch[1] ?? "");
    const job = state.contactImportJobs.get(jobId);
    if (!job) {
      throw Object.assign(new Error("Import job not found"), { status: 404 });
    }
    return job as T;
  }
  const contactPrefsMatch = clean.match(
    /^\/v1\/admin\/contacts\/([^/]+)\/preferences$/,
  );
  if (contactPrefsMatch) {
    const id = decodeURIComponent(contactPrefsMatch[1]!);
    const c = state.contacts.find((x) => x.id === id) ?? state.contacts[0]!;
    const current: NonNullable<ContactPreferences> = state.preferences.get(
      c.id,
    ) ?? {
      id: `pref_${c.id}`,
      userId: c.externalId ?? c.id,
      email: c.email ?? "",
      unsubscribedAll: false,
      suppressed: false,
      bounceCount: 0,
      categories: { onboarding: true, product: true },
    };
    if (m === "PUT" && body && typeof body === "object") {
      const patch = body as Partial<NonNullable<ContactPreferences>>;
      const updated = {
        ...current,
        ...patch,
        categories: { ...current.categories, ...(patch.categories ?? {}) },
      };
      state.preferences.set(c.id, updated);
      if (patch.suppressed === false) {
        state.suppressions = state.suppressions.filter(
          (s) => s.email !== c.email,
        );
      }
      return { preferences: updated } as T;
    }
    return { preferences: current } as T;
  }
  const contactTimelineMatch = clean.match(
    /^\/v1\/admin\/contacts\/([^/]+)\/timeline$/,
  );
  if (contactTimelineMatch) {
    const id = decodeURIComponent(contactTimelineMatch[1]!);
    const c = state.contacts.find((x) => x.id === id) ?? state.contacts[0]!;
    const timeline: TimelineEntry[] = [
      {
        type: "event",
        timestamp: isoAgo(14),
        data: { event: "subscription.created", properties: { plan: "pro" } },
      },
      {
        type: "email",
        timestamp: isoAgo(180),
        data: {
          templateKey: "activation-quickstart",
          subject: "Welcome to Forgeline — your first AI review in 3 minutes",
          status: "delivered",
          toEmail: c.email,
        },
      },
      {
        type: "journey",
        timestamp: isoAgo(240),
        data: { journeyId: "activation-welcome", status: "completed" },
      },
    ];
    return { timeline, total: timeline.length, limit: 100, offset: 0 } as T;
  }
  const contactActivityMatch = clean.match(
    /^\/v1\/admin\/reporting\/contacts\/([^/]+)\/activity$/,
  );
  if (contactActivityMatch) {
    const id = decodeURIComponent(contactActivityMatch[1]!);
    const c = state.contacts.find((x) => x.id === id) ?? state.contacts[0]!;
    const sends = state.emails
      .filter((e) => e.toEmail === c.email)
      .map((e) => ({
        id: e.id,
        templateKey: e.templateKey,
        subject: e.subject,
        status: e.status,
        sentAt: e.sentAt,
        deliveredAt: e.deliveredAt,
        openedAt: e.openedAt,
        clickedAt: e.clickedAt,
        bouncedAt: e.bouncedAt,
        complainedAt: e.complainedAt,
        bounceType: e.bouncedAt ? "hard" : null,
        createdAt: e.createdAt,
      }));
    const activity: ContactActivity = {
      contact: { externalId: c.externalId ?? c.id, email: c.email },
      sends,
      total: sends.length,
      limit: 50,
      offset: 0,
    };
    return activity as T;
  }
  const contactMatch = clean.match(/^\/v1\/admin\/contacts\/([^/]+)$/);
  if (contactMatch) {
    const id = decodeURIComponent(contactMatch[1]!);
    const idx = state.contacts.findIndex(
      (x) => x.id === id || x.externalId === id,
    );
    if (m === "PATCH") {
      const c = idx !== -1 ? state.contacts[idx] : undefined;
      if (!c) {
        throw Object.assign(new Error("Contact not found"), { status: 404 });
      }
      const payload = (body ?? {}) as {
        email?: string;
        properties?: Record<string, unknown>;
      };
      if (payload.email !== undefined) {
        c.email = payload.email.trim().toLowerCase() || null;
      }
      if (payload.properties) {
        const next: Record<string, unknown> = { ...c.properties };
        for (const [k, v] of Object.entries(payload.properties)) {
          if (v === null || v === undefined) delete next[k];
          else next[k] = v;
        }
        c.properties = next;
      }
      c.updatedAt = new Date().toISOString();
      for (const g of state.groups) {
        for (const mem of g.recentMembers) {
          if (mem.contactId === c.id) {
            mem.email = c.email;
            mem.externalId = c.externalId;
          }
        }
      }
      return { contact: c } as T;
    }
    if (m === "DELETE") {
      const c = idx !== -1 ? state.contacts[idx] : undefined;
      if (!c) {
        throw Object.assign(new Error("Contact not found"), { status: 404 });
      }
      state.contacts.splice(idx, 1);
      state.preferences.delete(c.id);
      for (const g of state.groups) {
        const before = g.recentMembers.length;
        g.recentMembers = g.recentMembers.filter(
          (mem) => mem.contactId !== c.id,
        );
        if (g.recentMembers.length < before) {
          g.memberCount = Math.max(0, g.memberCount - 1);
        }
      }
      return { deleted: true } as T;
    }
    const c = (idx !== -1 ? state.contacts[idx] : state.contacts[0])!;
    const memberships = state.groups
      .flatMap((g) => {
        const mem = g.recentMembers.find((x) => x.contactId === c.id);
        if (!mem) return [];
        return [
          {
            groupType: g.groupType,
            groupKey: g.groupKey,
            displayName: g.displayName,
            role: mem.role,
            joinedAt: mem.joinedAt,
          },
        ];
      })
      .sort((a, b) => a.groupType.localeCompare(b.groupType));
    return {
      contact: c,
      preferences: state.preferences.get(c.id) ?? null,
      revenue: {
        totals: [{ currency: "USD", total: 1788, count: 6 }],
        lastValuedAt: isoAgo(14),
      },
      groups: memberships,
    } as T;
  }

  // Events
  if (clean === "/v1/admin/events/sources") {
    const sources: SourceEntry[] = [
      {
        name: "api",
        occurrences: 14210,
        firstSeenAt: isoAgo(60 * 24 * 90),
        lastSeenAt: isoAgo(2),
        kind: "builtin",
        label: "Data-plane API (@hogsend/client & @hogsend/js)",
      },
      {
        name: "stripe",
        occurrences: 1840,
        firstSeenAt: isoAgo(60 * 24 * 90),
        lastSeenAt: isoAgo(14),
        kind: "connector",
        label: "Stripe signed webhooks",
      },
      {
        name: "posthog",
        occurrences: 8620,
        firstSeenAt: isoAgo(60 * 24 * 90),
        lastSeenAt: isoAgo(5),
        kind: "connector",
        label: "PostHog webhook bridge",
      },
    ];
    return { sources } as T;
  }
  if (clean === "/v1/admin/events/names") {
    const names: TargetingEventName[] = [
      {
        name: "user.created",
        occurrences: 4820,
        lastSeenAt: isoAgo(11),
        usedBy: ["activation-welcome", "feedback-nps"],
      },
      {
        name: "trial.started",
        occurrences: 1144,
        lastSeenAt: isoAgo(48),
        usedBy: ["conversion-trial-upgrade"],
      },
      {
        name: "subscription.created",
        occurrences: 429,
        lastSeenAt: isoAgo(14),
        usedBy: ["conversion-trial-upgrade"],
      },
      {
        name: "payment.failed",
        occurrences: 195,
        lastSeenAt: isoAgo(320),
        usedBy: ["churn-prevention"],
      },
      {
        name: "nps.submitted",
        occurrences: 612,
        lastSeenAt: isoAgo(488),
        usedBy: ["feedback-nps"],
      },
    ];
    return { note: "Demo catalog", events: names } as T;
  }
  if (clean === "/v1/admin/events") {
    if (m === "POST" && body && typeof body === "object") {
      const payload = body as {
        event?: string;
        userId?: string;
        userEmail?: string;
        properties?: Record<string, unknown>;
        streamId?: string;
      };
      const matchedStream = payload.streamId
        ? state.streams.find((s) => s.id === payload.streamId)
        : undefined;
      if (matchedStream) {
        matchedStream.events24h += 1;
        matchedStream.events7d += 1;
        matchedStream.lastEventAt = new Date().toISOString();
        matchedStream.health = "live";
      }
      const item: EventListItem = {
        id: `evt_live_${Date.now()}`,
        userId: payload.userId ?? "usr_maya_01",
        event: payload.event ?? "feature.used",
        properties: payload.properties ?? {},
        occurredAt: new Date().toISOString(),
        source: "studio",
        streamId: matchedStream?.id ?? null,
        stream: matchedStream
          ? {
              id: matchedStream.id,
              slug: matchedStream.slug,
              name: matchedStream.name,
              color: matchedStream.color,
            }
          : null,
        userEmail: payload.userEmail ?? "maya@linearforge.dev",
        contactId: "cnt_01",
      };
      state.events.unshift(item);
      return { stored: true, exits: [] } as T;
    }
    const streamId =
      typeof query?.streamId === "string" ? query.streamId : null;
    const filteredEvents = streamId
      ? state.events.filter((e) => e.streamId === streamId)
      : state.events;
    return {
      events: filteredEvents,
      total: filteredEvents.length,
      limit: 50,
      offset: 0,
    } as T;
  }
  const eventMatch = clean.match(/^\/v1\/admin\/events\/([^/]+)$/);
  if (eventMatch) {
    const id = decodeURIComponent(eventMatch[1]!);
    return {
      event: state.events.find((e) => e.id === id) ?? state.events[0]!,
    } as T;
  }

  // Groups
  if (clean === "/v1/admin/groups/types") {
    const counts = new Map<string, number>();
    for (const g of state.groups) {
      counts.set(g.groupType, (counts.get(g.groupType) ?? 0) + 1);
    }
    const types = [...counts.entries()]
      .map(([groupType, count]) => ({ groupType, count }))
      .sort(
        (a, b) => b.count - a.count || a.groupType.localeCompare(b.groupType),
      );
    return { types } as T;
  }
  if (clean === "/v1/admin/groups") {
    if (m === "POST") {
      const payload = (body ?? {}) as {
        groupType?: string;
        groupKey?: string;
        displayName?: string;
        properties?: Record<string, unknown>;
      };
      const groupType = payload.groupType?.trim();
      const groupKey = payload.groupKey?.trim();
      if (!groupType || !groupKey) {
        throw Object.assign(new Error("groupType and groupKey are required"), {
          status: 400,
        });
      }
      const now = new Date().toISOString();
      const existing = state.groups.find(
        (g) => g.groupType === groupType && g.groupKey === groupKey,
      );
      if (existing) {
        if (payload.displayName !== undefined) {
          existing.displayName = payload.displayName.trim() || null;
        }
        if (payload.properties) {
          existing.properties = {
            ...existing.properties,
            ...payload.properties,
          };
        }
        existing.lastSeenAt = now;
        return { group: existing } as T;
      }
      const created: AdminGroupDetail = {
        id: `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        groupType,
        groupKey,
        displayName: payload.displayName?.trim() || null,
        properties: { ...(payload.properties ?? {}) },
        memberCount: 0,
        revenueTotals: [],
        revenueBase: 0,
        firstSeenAt: now,
        lastSeenAt: now,
        recentMembers: [],
        recentEvents: [],
      };
      state.groups.unshift(created);
      return { group: created } as T;
    }

    let list = [...state.groups];
    if (query?.groupType) {
      list = list.filter((g) => g.groupType === String(query.groupType));
    }
    if (query?.search) {
      const q = String(query.search).toLowerCase();
      list = list.filter(
        (g) =>
          g.groupKey.toLowerCase().includes(q) ||
          (g.displayName ?? "").toLowerCase().includes(q),
      );
    }
    const sort = String(query?.sort ?? "lastSeen");
    const dir = query?.order === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (sort === "name") {
        return (
          (a.displayName || a.groupKey).localeCompare(
            b.displayName || b.groupKey,
          ) * dir
        );
      }
      if (sort === "members") return (a.memberCount - b.memberCount) * dir;
      if (sort === "revenue") {
        const ra =
          a.revenueBase ?? a.revenueTotals.reduce((acc, r) => acc + r.total, 0);
        const rb =
          b.revenueBase ?? b.revenueTotals.reduce((acc, r) => acc + r.total, 0);
        return (ra - rb) * dir;
      }
      return a.lastSeenAt.localeCompare(b.lastSeenAt) * dir;
    });
    const limit = Number(query?.limit ?? 50);
    const offset = Number(query?.offset ?? 0);
    return {
      groups: list.slice(offset, offset + limit),
      total: list.length,
      limit,
      offset,
      fx: { baseCurrency: state.fxBase ?? "USD", asOf: dayIso(0) },
    } as T;
  }

  const groupMemberDeleteMatch = clean.match(
    /^\/v1\/admin\/groups\/([^/]+)\/([^/]+)\/members\/([^/]+)$/,
  );
  if (groupMemberDeleteMatch && m === "DELETE") {
    const groupType = decodeURIComponent(groupMemberDeleteMatch[1]!);
    const groupKey = decodeURIComponent(groupMemberDeleteMatch[2]!);
    const contactId = decodeURIComponent(groupMemberDeleteMatch[3]!);
    const g = state.groups.find(
      (x) => x.groupType === groupType && x.groupKey === groupKey,
    );
    if (!g) {
      throw Object.assign(new Error("Group not found"), { status: 404 });
    }
    const before = g.recentMembers.length;
    g.recentMembers = g.recentMembers.filter(
      (mem) => mem.contactId !== contactId,
    );
    const removed = g.recentMembers.length < before;
    if (removed) {
      g.memberCount = Math.max(0, g.memberCount - 1);
    }
    return { removed } as T;
  }

  const groupMembersMatch = clean.match(
    /^\/v1\/admin\/groups\/([^/]+)\/([^/]+)\/members$/,
  );
  if (groupMembersMatch) {
    const groupType = decodeURIComponent(groupMembersMatch[1]!);
    const groupKey = decodeURIComponent(groupMembersMatch[2]!);
    const g = state.groups.find(
      (x) => x.groupType === groupType && x.groupKey === groupKey,
    );
    if (!g) {
      throw Object.assign(new Error("Group not found"), { status: 404 });
    }
    if (m === "POST") {
      const payload = (body ?? {}) as { contactId?: string; role?: string };
      const contact = state.contacts.find((c) => c.id === payload.contactId);
      if (!contact) {
        throw Object.assign(new Error("Contact not found"), { status: 404 });
      }
      const existing = g.recentMembers.find(
        (mem) => mem.contactId === contact.id,
      );
      if (existing) {
        return {
          membership: {
            id: `gm_${g.id}_${contact.id}`,
            groupId: g.id,
            contactId: contact.id,
            role: existing.role,
            joinedAt: existing.joinedAt,
          },
          created: false,
        } as T;
      }
      const now = new Date().toISOString();
      const role = payload.role?.trim() || null;
      g.recentMembers.unshift({
        contactId: contact.id,
        email: contact.email,
        externalId: contact.externalId,
        role,
        joinedAt: now,
      });
      g.memberCount += 1;
      return {
        membership: {
          id: `gm_${g.id}_${contact.id}`,
          groupId: g.id,
          contactId: contact.id,
          role,
          joinedAt: now,
        },
        created: true,
      } as T;
    }
    return {
      members: g.recentMembers,
      total: g.recentMembers.length,
      limit: Number(query?.limit ?? 50),
      offset: Number(query?.offset ?? 0),
    } as T;
  }

  const groupDetailMatch = clean.match(
    /^\/v1\/admin\/groups\/([^/]+)\/([^/]+)$/,
  );
  if (groupDetailMatch) {
    const groupType = decodeURIComponent(groupDetailMatch[1]!);
    const groupKey = decodeURIComponent(groupDetailMatch[2]!);
    const idx = state.groups.findIndex(
      (x) => x.groupType === groupType && x.groupKey === groupKey,
    );
    const g = idx !== -1 ? state.groups[idx] : undefined;
    if (!g) {
      throw Object.assign(new Error("Group not found"), { status: 404 });
    }
    if (m === "PATCH") {
      const payload = (body ?? {}) as {
        displayName?: string | null;
        properties?: Record<string, unknown>;
        replaceProperties?: boolean;
      };
      if (payload.displayName !== undefined) {
        g.displayName =
          payload.displayName === null
            ? null
            : payload.displayName.trim() || null;
      }
      if (payload.properties !== undefined) {
        if (payload.replaceProperties) {
          const next: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(payload.properties)) {
            if (v !== null && v !== undefined) next[k] = v;
          }
          g.properties = next;
        } else {
          const next: Record<string, unknown> = { ...g.properties };
          for (const [k, v] of Object.entries(payload.properties)) {
            if (v === null || v === undefined) delete next[k];
            else next[k] = v;
          }
          g.properties = next;
        }
      }
      g.lastSeenAt = new Date().toISOString();
      return { group: g } as T;
    }
    if (m === "DELETE") {
      state.groups.splice(idx, 1);
      return { deleted: true } as T;
    }
    return {
      group: g,
      fx: { baseCurrency: state.fxBase ?? "USD", asOf: dayIso(0) },
    } as T;
  }

  // Referrals
  if (clean === "/v1/admin/referrals/overview") {
    const overview: ReferralOverview = {
      referral: "default",
      referrals: ["default"],
      definition: {
        id: "default",
        name: "Developer Referral Loop",
        description: "Invite a teammate — credit tracked across 2 levels.",
        qualifyEvent: "subscription.created",
        qualifyHasConditions: false,
        bindWindowMs: 30 * 86_400_000,
        destination: "https://forgeline.dev/signup",
        campaign: "refer-a-dev",
        hooks: ["beforeTouch", "beforeQualify"],
      },
      from: dayIso(30),
      to: dayIso(0),
      referrers: 84,
      links: 84,
      funnel: { touched: 642, bound: 214, qualified: 78, converted: 52 },
      rejected: {
        total: 14,
        byReason: [
          { reason: "self", count: 9 },
          { reason: "bot", count: 5 },
        ],
      },
      sources: [
        { source: "shared_link", count: 510 },
        { source: "email_footer", count: 132 },
      ],
      refereeValue: [{ currency: "USD", value: 14820 }],
      granularity: "day",
      series: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
        date: dayIso(d),
        touched: 18 + i * 2,
        bound: 7 + (i % 3),
        qualified: 3 + (i % 2),
      })),
    };
    return overview as T;
  }
  if (clean === "/v1/admin/referrals") {
    const beneficiaries: ReferralBeneficiary[] = [
      {
        contactId: "cnt_01",
        contact: {
          id: "cnt_01",
          email: "maya@linearforge.dev",
          externalId: "usr_maya_01",
        },
        direct: { touched: 42, bound: 16, qualified: 7 },
        tree: [
          {
            level: 1,
            referees: 7,
            conversions: 6,
            value: [{ currency: "USD", value: 2682 }],
          },
          {
            level: 2,
            referees: 3,
            conversions: 2,
            value: [{ currency: "USD", value: 447 }],
          },
        ],
        value: [{ currency: "USD", value: 3129 }],
      },
    ];
    return {
      referral: "default",
      referrals: ["default"],
      model: String(query?.model ?? "last_touch"),
      window: String(query?.window ?? "30d"),
      depth: Number(query?.depth ?? 2),
      weights: [1, 0.5],
      beneficiaries,
      limit: 50,
      offset: 0,
      nextOffset: null,
    } as T;
  }
  const refDetailMatch = clean.match(/^\/v1\/admin\/referrals\/([^/]+)$/);
  if (refDetailMatch) {
    return {
      referral: "default",
      referrals: ["default"],
      contactId: decodeURIComponent(refDetailMatch[1]!),
      contact: {
        id: "cnt_01",
        email: "maya@linearforge.dev",
        externalId: "usr_maya_01",
      },
      depth: 2,
      links: [
        {
          id: "rl_01",
          slug: "maya-forgeline",
          vanityUrl: "https://api.forgeline.dev/l/maya-forgeline",
          url: "https://api.forgeline.dev/l/maya-forgeline",
          originalUrl: "https://forgeline.dev/signup",
          campaign: "refer-a-dev",
          clickCount: 42,
          createdAt: isoAgo(60 * 24 * 30),
        },
      ],
      nodes: [],
      touches: [],
    } as T;
  }

  // Campaigns
  if (clean === "/v1/admin/campaigns") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as CreateCampaignBody;
      const audienceKind = b.list ? "list" : "bucket";
      const audienceId = b.list ?? b.bucket ?? "product-updates";
      const scheduledAt = b.sendAt ?? null;
      const isScheduled =
        scheduledAt !== null && new Date(scheduledAt).getTime() > Date.now();
      const status = isScheduled ? "scheduled" : "queued";
      const created: Campaign = {
        id: `cmp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name: b.name ?? `Campaign to ${audienceKind} ${audienceId}`,
        status,
        audienceKind,
        audienceId,
        templateKey: b.template,
        subject: b.subject ?? null,
        fromEmail: b.from ?? null,
        totalRecipients: 0,
        sentCount: 0,
        skippedCount: 0,
        failedCount: 0,
        steps: null,
        currentStep: 0,
        nextStepAt: null,
        scheduledAt,
        canceledAt: null,
        startedAt: null,
        completedAt: null,
        createdAt: new Date().toISOString(),
      };
      state.campaigns.unshift(created);
      const response: CreateCampaignResponse = {
        campaignId: created.id,
        status: created.status,
        scheduledAt: created.scheduledAt,
      };
      return response as T;
    }
    return { campaigns: state.campaigns, hasMore: false } as T;
  }
  const cmpStatsMatch = clean.match(/^\/v1\/admin\/campaigns\/([^/]+)\/stats$/);
  if (cmpStatsMatch) {
    const stats: CampaignStats = {
      sends: 408,
      delivered: 405,
      opened: 294,
      clicked: 142,
      bounced: 3,
      complained: 0,
      failed: 0,
      skipped: 4,
      lastSentAt: isoAgo(60 * 24 * 5),
    };
    return stats as T;
  }
  const cmpCancelMatch = clean.match(
    /^\/v1\/admin\/campaigns\/([^/]+)\/cancel$/,
  );
  if (cmpCancelMatch && m === "POST") {
    const id = decodeURIComponent(cmpCancelMatch[1]!);
    const target =
      state.campaigns.find((c) => c.id === id) ?? state.campaigns[0]!;
    target.status = "canceled";
    target.canceledAt = new Date().toISOString();
    return target as T;
  }
  const cmpMatch = clean.match(/^\/v1\/admin\/campaigns\/([^/]+)$/);
  if (cmpMatch) {
    const id = decodeURIComponent(cmpMatch[1]!);
    return (state.campaigns.find((c) => c.id === id) ??
      state.campaigns[0]) as T;
  }

  // Flags
  if (clean === "/v1/admin/flags") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as Partial<Flag>;
      const created: Flag = {
        id: `flg_${Date.now()}`,
        key: b.key ?? "new-flag",
        name: b.name ?? "New Flag",
        description: b.description ?? null,
        enabled: b.enabled ?? true,
        type: b.type ?? "boolean",
        variants: b.variants ?? [],
        defaultValue: b.defaultValue ?? false,
        targeting: b.targeting ?? [],
        rollout: b.rollout ?? 100,
        conditionSets: b.conditionSets ?? [{ targeting: [], rollout: 100 }],
        origin: "native",
        archivedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      state.flags.unshift(created);
      return { flag: created } as T;
    }
    return { flags: state.flags } as T;
  }
  const flagMatch = clean.match(/^\/v1\/admin\/flags\/([^/]+)$/);
  if (flagMatch) {
    const id = decodeURIComponent(flagMatch[1]!);
    const fl = state.flags.find((f) => f.id === id) ?? state.flags[0]!;
    if (m === "PATCH" && body && typeof body === "object") {
      Object.assign(fl, body, { updatedAt: new Date().toISOString() });
      return { flag: fl } as T;
    }
    if (m === "DELETE") {
      state.flags = state.flags.filter((f) => f.id !== id);
      return { archived: true } as T;
    }
    return { flag: fl } as T;
  }

  // Links
  if (clean === "/v1/admin/links") {
    return {
      links: state.links,
      total: state.links.length,
      limit: 200,
      offset: 0,
    } as T;
  }
  const linkMatch = clean.match(/^\/v1\/admin\/links\/([^/]+)$/);
  if (linkMatch) {
    return (state.links.find(
      (l) => l.id === decodeURIComponent(linkMatch[1]!),
    ) ?? state.links[0]) as T;
  }

  // Deals
  if (clean === "/v1/admin/deals/stats") {
    const stats: DealsStats = {
      funnelId: "saas-revenue",
      funnels: [
        {
          id: "saas-revenue",
          name: "Self-Serve Revenue",
          stageOrder: ["lead", "quoted", "sold", "lost"],
        },
      ],
      stageOrder: ["lead", "quoted", "sold", "lost"],
      stages: { lead: 142, quoted: 48, sold: 32, lost: 11 },
      reached: { lead: 233, quoted: 91, sold: 32, lost: 11 },
      currencies: [
        {
          currency: "USD",
          soldRevenue30d: 18420,
          soldRevenueLifetime: 142800,
          soldCount30d: 32,
          soldCountLifetime: 284,
          openPipelineValue: 14350,
          openPipelineCount: 48,
          averageOrderValue: 575,
        },
      ],
      avgTimeToCloseHours: 118,
      providers: ["stripe"],
    };
    return stats as T;
  }
  if (clean === "/v1/admin/deals/timeseries") {
    const ts: DealsTimeseries = {
      days: Number(query?.days ?? 60),
      revenue: [
        {
          currency: "USD",
          points: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
            date: dayIso(d),
            value: 1400 + i * 320,
          })),
        },
      ],
      counts: {
        sold: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
          date: dayIso(d),
          value: 3 + (i % 4),
        })),
        quoted: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
          date: dayIso(d),
          value: 6 + (i % 3),
        })),
        created: [6, 5, 4, 3, 2, 1, 0].map((d, i) => ({
          date: dayIso(d),
          value: 14 + i,
        })),
      },
    };
    return ts as T;
  }
  if (clean === "/v1/admin/deals") {
    return {
      deals: state.deals,
      total: state.deals.length,
      limit: 50,
      offset: 0,
    } as T;
  }

  // Lists, suppressions, API keys, connectors, FX, targeting, agent
  if (clean === "/v1/admin/lists") {
    const lists: DefinedListMeta[] = [
      {
        id: "onboarding",
        name: "Onboarding",
        description: "Activation and setup guides",
        defaultOptIn: true,
        enabled: true,
        kind: "topic",
      },
      {
        id: "product",
        name: "Product updates",
        description: "Changelogs and feature launches",
        defaultOptIn: true,
        enabled: true,
        kind: "topic",
      },
    ];
    return { lists } as T;
  }
  if (clean === "/v1/admin/suppressions") {
    const type = typeof query?.type === "string" ? query.type : undefined;
    const filtered = state.suppressions.filter((s) => {
      if (type === "bounced") return s.bounceCount > 0;
      if (type === "unsubscribed") return s.unsubscribedAll;
      if (type === "complained") return s.suppressed && s.bounceCount === 0;
      return true;
    });
    return {
      suppressions: filtered,
      total: filtered.length,
      limit: 200,
      offset: 0,
    } as T;
  }
  if (clean === "/v1/admin/suppressions/import" && m === "POST") {
    const b = (body ?? {}) as {
      format?: "csv" | "json";
      data?: string;
      fileName?: string;
    };
    const rawData = typeof b.data === "string" ? b.data : "";
    const parsedRows: Array<{
      email: string;
      reason?: string;
      externalId?: string;
    }> = [];
    if (b.format === "json") {
      try {
        const arr = JSON.parse(rawData) as Array<{
          email?: string;
          reason?: string;
          externalId?: string;
        }>;
        if (Array.isArray(arr)) {
          for (const row of arr) {
            if (row?.email?.trim()) {
              parsedRows.push({
                email: row.email.trim().toLowerCase(),
                reason: row.reason?.trim().toLowerCase(),
                externalId: row.externalId?.trim(),
              });
            }
          }
        }
      } catch {
        // Ignore malformed JSON in demo mock
      }
    } else {
      const lines = rawData
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length > 0) {
        const firstCols = (lines[0] ?? "")
          .split(",")
          .map((c) => c.trim().toLowerCase());
        const hasHeader = firstCols.includes("email");
        const emailIdx = hasHeader ? firstCols.indexOf("email") : 0;
        const reasonIdx = hasHeader ? firstCols.indexOf("reason") : 1;
        const extIdx = hasHeader ? firstCols.indexOf("externalid") : 2;
        const dataLines = hasHeader ? lines.slice(1) : lines;
        for (const line of dataLines) {
          const cols = line.split(",").map((c) => c.trim());
          const email = cols[emailIdx]?.toLowerCase();
          if (email?.includes("@")) {
            parsedRows.push({
              email,
              reason:
                reasonIdx >= 0 ? cols[reasonIdx]?.toLowerCase() : undefined,
              externalId: extIdx >= 0 ? cols[extIdx] || undefined : undefined,
            });
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    for (const row of parsedRows) {
      const reason =
        row.reason === "bounced" ||
        row.reason === "complained" ||
        row.reason === "unsubscribed"
          ? row.reason
          : "unsubscribed";
      const existing = state.suppressions.find((s) => s.email === row.email);
      if (existing) {
        if (reason === "unsubscribed") existing.unsubscribedAll = true;
        if (reason === "bounced") {
          existing.suppressed = true;
          existing.suppressedAt = nowIso;
          existing.bounceCount = Math.max(existing.bounceCount, 1);
          existing.lastBounceAt = nowIso;
        }
        if (reason === "complained") {
          existing.suppressed = true;
          existing.suppressedAt = nowIso;
        }
      } else {
        state.suppressions.unshift({
          id: `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          userId: row.externalId || row.email,
          email: row.email,
          unsubscribedAll: reason === "unsubscribed",
          suppressed: reason === "bounced" || reason === "complained",
          bounceCount: reason === "bounced" ? 1 : 0,
          categories: {},
          suppressedAt:
            reason === "bounced" || reason === "complained" ? nowIso : null,
          lastBounceAt: reason === "bounced" ? nowIso : null,
        });
      }
    }

    return {
      jobId: `imp_demo_${Date.now()}`,
      status: "completed",
    } as T;
  }

  // Outbound webhooks
  if (clean === "/v1/admin/webhooks") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as {
        url?: string;
        description?: string;
        eventTypes?: string[];
        disabled?: boolean;
        kind?: string;
        config?: Record<string, unknown> | null;
      };
      const kind = b.kind ?? "webhook";
      const nowIso = new Date().toISOString();
      const rand = Math.random().toString(36).slice(2, 10);
      const secret =
        kind === "webhook"
          ? `whsec_demo_${rand}_${Date.now().toString(36)}`
          : undefined;
      const created: WebhookEndpoint = {
        id: `wh_${Date.now()}_${rand.slice(0, 4)}`,
        url: b.url ?? "https://example.com/webhook",
        description: b.description ?? null,
        eventTypes: b.eventTypes ?? ["email.delivered"],
        secretPrefix: secret ? secret.slice(0, 12) : null,
        kind,
        config: b.config ?? null,
        status: b.disabled ? "disabled" : "enabled",
        organizationId: null,
        lastDeliveryAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.webhooks.unshift(created);
      return (secret ? { ...created, secret } : created) as T;
    }
    return {
      endpoints: state.webhooks,
      total: state.webhooks.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const whRotateMatch = clean.match(
    /^\/v1\/admin\/webhooks\/([^/]+)\/rotate-secret$/,
  );
  if (whRotateMatch && m === "POST") {
    const id = decodeURIComponent(whRotateMatch[1] ?? "");
    const ep = state.webhooks.find((w) => w.id === id);
    const secret = `whsec_rot_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    const secretPrefix = secret.slice(0, 12);
    if (ep) {
      ep.secretPrefix = secretPrefix;
      ep.updatedAt = new Date().toISOString();
    }
    return { id, secret, secretPrefix } as T;
  }
  const whTestMatch = clean.match(/^\/v1\/admin\/webhooks\/([^/]+)\/test$/);
  if (whTestMatch && m === "POST") {
    const id = decodeURIComponent(whTestMatch[1] ?? "");
    const ep = state.webhooks.find((w) => w.id === id);
    if (ep) {
      ep.lastDeliveryAt = new Date().toISOString();
    }
    return { enqueued: true, eventType: "webhook.test" } as T;
  }
  const whIdMatch = clean.match(/^\/v1\/admin\/webhooks\/([^/]+)$/);
  if (whIdMatch) {
    const id = decodeURIComponent(whIdMatch[1] ?? "");
    const idx = state.webhooks.findIndex((w) => w.id === id);
    const ep = idx >= 0 ? state.webhooks[idx] : undefined;
    if (m === "GET" && ep) {
      return ep as T;
    }
    if (m === "PATCH" && ep && body && typeof body === "object") {
      const b = body as {
        url?: string;
        description?: string | null;
        eventTypes?: string[];
        disabled?: boolean;
        kind?: string;
        config?: Record<string, unknown> | null;
      };
      if (b.url !== undefined) ep.url = b.url;
      if (b.description !== undefined) ep.description = b.description;
      if (b.eventTypes !== undefined) ep.eventTypes = b.eventTypes;
      if (b.disabled !== undefined) {
        ep.status = b.disabled ? "disabled" : "enabled";
      }
      if (b.kind !== undefined) ep.kind = b.kind;
      if (b.config !== undefined) ep.config = b.config;
      ep.updatedAt = new Date().toISOString();
      return ep as T;
    }
    if (m === "DELETE") {
      if (idx >= 0) state.webhooks.splice(idx, 1);
      return { deleted: true } as T;
    }
  }

  // Alerts (rules & history)
  if (clean === "/v1/admin/alerts/rules") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as {
        name?: string;
        type?: string;
        threshold?: Record<string, number>;
        channel?: string;
        channelConfig?: Record<string, string>;
        cooldownMinutes?: number;
      };
      const nowIso = new Date().toISOString();
      const created: AlertRule = {
        id: `alr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: b.name ?? "Alert rule",
        type: b.type ?? "bounce_rate_exceeded",
        threshold: b.threshold ?? { rate: 0.05, windowMinutes: 60 },
        channel: b.channel ?? "webhook",
        channelConfig: b.channelConfig ?? {},
        enabled: true,
        cooldownMinutes: b.cooldownMinutes ?? 60,
        lastFiredAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.alertRules.unshift(created);
      return { rule: created } as T;
    }
    return {
      rules: state.alertRules,
      total: state.alertRules.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const alertRuleMatch = clean.match(/^\/v1\/admin\/alerts\/rules\/([^/]+)$/);
  if (alertRuleMatch) {
    const id = decodeURIComponent(alertRuleMatch[1] ?? "");
    const idx = state.alertRules.findIndex((r) => r.id === id);
    const rule = idx >= 0 ? state.alertRules[idx] : undefined;
    if (m === "PATCH" && rule && body && typeof body === "object") {
      const b = body as {
        name?: string;
        threshold?: Record<string, number>;
        channelConfig?: Record<string, string>;
        enabled?: boolean;
        cooldownMinutes?: number;
      };
      if (b.name !== undefined) rule.name = b.name;
      if (b.threshold !== undefined) rule.threshold = b.threshold;
      if (b.channelConfig !== undefined) rule.channelConfig = b.channelConfig;
      if (b.enabled !== undefined) rule.enabled = b.enabled;
      if (b.cooldownMinutes !== undefined) {
        rule.cooldownMinutes = b.cooldownMinutes;
      }
      rule.updatedAt = new Date().toISOString();
      return { rule } as T;
    }
    if (m === "DELETE") {
      if (idx >= 0) state.alertRules.splice(idx, 1);
      return { deleted: true } as T;
    }
  }
  if (clean === "/v1/admin/alerts/history") {
    const ruleId = typeof query?.ruleId === "string" ? query.ruleId : undefined;
    const filtered = ruleId
      ? state.alertHistory.filter((h) => h.alertRuleId === ruleId)
      : state.alertHistory;
    return {
      history: filtered,
      total: filtered.length,
      limit: 100,
      offset: 0,
    } as T;
  }

  if (clean === "/v1/admin/api-keys") {
    if (m === "POST" && body && typeof body === "object") {
      const b = body as { name?: string; scopes?: string[] };
      const created: ApiKey = {
        id: `key_${Date.now()}`,
        name: b.name ?? "Demo key",
        keyPrefix: "hsk_demo_42af",
        scopes: b.scopes ?? ["read"],
        createdBy: "demo@forgeline.dev",
        lastUsedAt: null,
        revokedAt: null,
        expiresAt: null,
        createdAt: new Date().toISOString(),
      };
      state.apiKeys.unshift(created);
      return { ...created, key: "hsk_demo_42af_not_a_real_secret_key" } as T;
    }
    return {
      keys: state.apiKeys,
      total: state.apiKeys.length,
      limit: 100,
      offset: 0,
    } as T;
  }
  const keyRotateMatch = clean.match(
    /^\/v1\/admin\/api-keys\/([^/]+)\/rotate$/,
  );
  if (keyRotateMatch && m === "POST") {
    const id = decodeURIComponent(keyRotateMatch[1] ?? "");
    const old = state.apiKeys.find((x) => x.id === id && x.revokedAt === null);
    const b = (body ?? {}) as {
      gracePeriodSeconds?: number;
      expiresAt?: string;
    };
    const graceSeconds = b.gracePeriodSeconds ?? 24 * 60 * 60;
    const now = new Date();
    const graceEnd = new Date(now.getTime() + graceSeconds * 1000);
    const oldExistingExpiry = old?.expiresAt ? new Date(old.expiresAt) : null;
    const oldExpiresAt = (
      oldExistingExpiry && oldExistingExpiry < graceEnd
        ? oldExistingExpiry
        : graceEnd
    ).toISOString();
    if (old) {
      old.expiresAt = oldExpiresAt;
    }
    const publishable = old?.keyPrefix.startsWith("pk_") ?? false;
    const rand = Math.random().toString(36).slice(2, 6);
    const prefix = publishable ? `pk_demo_${rand}` : `hsk_demo_${rand}`;
    const rawKey = `${prefix}_rotated_${Date.now().toString(36)}`;
    const created: ApiKey = {
      id: `key_${Date.now()}_${rand}`,
      name: old?.name ?? "Rotated key",
      keyPrefix: prefix,
      scopes: old ? [...old.scopes] : ["read"],
      streamId: old?.streamId ?? null,
      createdBy: "demo@forgeline.dev",
      lastUsedAt: null,
      revokedAt: null,
      expiresAt: b.expiresAt ?? null,
      createdAt: now.toISOString(),
    };
    state.apiKeys.unshift(created);
    return {
      ...created,
      key: rawKey,
      allowedOrigins: null,
      rotatedFrom: {
        id: old?.id ?? id,
        expiresAt: oldExpiresAt,
      },
    } as T;
  }
  const keyRevokeMatch = clean.match(/^\/v1\/admin\/api-keys\/([^/]+)$/);
  if (keyRevokeMatch && m === "DELETE") {
    const id = decodeURIComponent(keyRevokeMatch[1]!);
    const k = state.apiKeys.find((x) => x.id === id);
    if (k) k.revokedAt = new Date().toISOString();
    return { revoked: true } as T;
  }
  if (clean === "/v1/admin/settings/fx") {
    if (m === "PUT" && body && typeof body === "object") {
      state.fxBase =
        (body as { baseCurrency: string | null }).baseCurrency ?? null;
    } else if (m === "DELETE") {
      state.fxBase = "USD";
    }
    const fx: FxSettingState = {
      setting: { baseCurrency: state.fxBase },
      env: { baseCurrency: "USD" },
      effective: { baseCurrency: state.fxBase },
      provider: { id: "ecb", asOf: dayIso(0), servesEffectiveBase: true },
    };
    return fx as T;
  }
  if (clean === "/v1/admin/connectors") {
    const integrations: Integration[] = [
      {
        id: "stripe",
        name: "Stripe",
        transport: "webhook",
        hasConnector: true,
        hasDestination: false,
        description: "Signed billing & subscription events",
        credential: {
          connected: true,
          kind: "derived",
          updatedAt: isoAgo(60 * 24),
        },
        webhook: {
          url: "https://api.forgeline.dev/v1/webhooks/stripe",
          secretConfigured: true,
        },
      },
      {
        id: "posthog",
        name: "PostHog",
        transport: "webhook",
        hasConnector: true,
        hasDestination: true,
        description: "Bidirectional product events & identity stitching",
        credential: {
          connected: true,
          kind: "derived",
          updatedAt: isoAgo(60 * 24),
        },
        webhook: {
          url: "https://api.forgeline.dev/v1/webhooks/posthog",
          secretConfigured: true,
        },
      },
      {
        id: "resend",
        name: "Resend",
        transport: "webhook",
        hasConnector: true,
        hasDestination: true,
        description: "Default email delivery wire + bounce/complaint webhooks",
        credential: {
          connected: true,
          kind: "derived",
          updatedAt: isoAgo(60 * 24),
        },
      },
    ];
    return { integrations } as T;
  }
  if (clean === "/v1/admin/targeting/catalog") {
    const catalog: TargetingCatalog = {
      properties: ["plan", "company", "reposConnected", "npsScore"],
      operators: [
        { value: "eq", label: "equals", unary: false },
        { value: "neq", label: "does not equal", unary: false },
        { value: "gte", label: "≥", unary: false },
        { value: "lte", label: "≤", unary: false },
        { value: "exists", label: "is set", unary: true },
      ],
      buckets: state.buckets.map((b) => ({ id: b.id, name: b.name })),
      journeys: state.journeys.map((j) => ({ id: j.id, name: j.name })),
      dealStages: ["lead", "quoted", "sold", "lost"],
      events: [
        {
          name: "user.created",
          occurrences: 4820,
          lastSeenAt: isoAgo(11),
          usedBy: ["activation-welcome"],
        },
      ],
      campaigns: state.campaigns.map((c) => ({ id: c.id, name: c.name })),
      templates: TEMPLATE_CATALOG.map((t) => t.key),
    };
    return catalog as T;
  }
  if (clean === "/v1/admin/targeting/count") {
    return { matched: 412, sampled: 4820, estimatedTotal: 412 } as T;
  }
  if (clean === "/v1/admin/agent/config") {
    return { enabled: false, reason: "Disabled in static demo mode" } as T;
  }

  // Safe empty fallback for any secondary endpoint in demo mode
  return {} as T;
}
