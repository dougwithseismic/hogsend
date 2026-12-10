import { afterAll, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL =
  process.env.HOGSEND_TEST_DATABASE_URL ??
  "postgresql://growthhog:growthhog@localhost:5434/growthhog";

vi.mock("../lib/hatchet.js", () => ({
  hatchet: {
    durableTask: vi.fn(() => ({
      run: vi.fn(),
      runNoWait: vi.fn(),
      runAndWait: vi.fn(),
    })),
    task: vi.fn(() => ({
      run: vi.fn(),
      runNoWait: vi.fn(),
    })),
    events: { push: vi.fn() },
    runs: {
      cancel: vi.fn(),
      get: vi.fn(),
    },
    worker: vi.fn(),
  },
}));

const { emailPreferences, emailSends } = await import("@hogsend/db");
const { like } = await import("drizzle-orm");
const {
  createApp,
  createHogsendClient,
  DELIVERABILITY_THRESHOLDS,
  evaluateDeliverabilityStatus,
  surfaceDeliverabilityAlerts,
} = await import("@hogsend/engine");

const container = createHogsendClient();
const app = createApp(container);
const { db } = container;

const AUTH_HEADER = {
  Authorization: `Bearer ${process.env.ADMIN_API_KEY}`,
};

const RUN = `deliv-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

type LoggerArg = Parameters<typeof surfaceDeliverabilityAlerts>[0]["logger"];

function makeLogger() {
  return { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
}

class RollbackSentinel extends Error {
  constructor() {
    super("ROLLBACK_TEST_TX");
  }
}

/**
 * Run a callback against a real Postgres transaction whose `email_sends` slate
 * starts empty and always rolls back on exit — giving exact threshold tests
 * without mutating shared DB state.
 */
async function withCleanEmailSendsTx(
  fn: (tx: typeof db) => Promise<void>,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(emailSends);
      await fn(tx as unknown as typeof db);
      throw new RollbackSentinel();
    });
  } catch (err) {
    if (!(err instanceof RollbackSentinel)) throw err;
  }
}

afterAll(async () => {
  await db.delete(emailSends).where(like(emailSends.toEmail, `${RUN}-%`));
  await db
    .delete(emailPreferences)
    .where(like(emailPreferences.userId, `${RUN}-%`));
});

describe("evaluateDeliverabilityStatus", () => {
  it("returns insufficient_volume below minSampleSize (10 sends)", () => {
    const res = evaluateDeliverabilityStatus({
      sent: 9,
      bounced: 3,
      complained: 2,
    });
    expect(res.status).toBe("insufficient_volume");
    expect(res.bounceStatus).toBe("insufficient_volume");
    expect(res.complaintStatus).toBe("insufficient_volume");
    expect(res.bounceRate).toBeCloseTo(3 / 9, 5);
    expect(res.complaintRate).toBeCloseTo(2 / 9, 5);
  });

  it("returns healthy when bounce < 2% and complaint < 0.1%", () => {
    const res = evaluateDeliverabilityStatus({
      sent: 1000,
      bounced: 4,
      complained: 0,
    });
    expect(res.status).toBe("healthy");
    expect(res.bounceStatus).toBe("healthy");
    expect(res.complaintStatus).toBe("healthy");
    expect(res.bounceRate).toBe(0.004);
    expect(res.complaintRate).toBe(0);
  });

  it("flags warning at >= 0.1% complaints and critical at >= 0.3% complaints", () => {
    const warn = evaluateDeliverabilityStatus({
      sent: 1000,
      bounced: 0,
      complained: 1,
    });
    expect(warn.complaintRate).toBe(0.001);
    expect(warn.complaintStatus).toBe("warning");
    expect(warn.bounceStatus).toBe("healthy");
    expect(warn.status).toBe("warning");

    const crit = evaluateDeliverabilityStatus({
      sent: 1000,
      bounced: 0,
      complained: 3,
    });
    expect(crit.complaintRate).toBe(0.003);
    expect(crit.complaintStatus).toBe("critical");
    expect(crit.status).toBe("critical");
  });

  it("flags warning at >= 2% bounces and critical at >= 5% bounces", () => {
    const warn = evaluateDeliverabilityStatus({
      sent: 100,
      bounced: 2,
      complained: 0,
    });
    expect(warn.bounceRate).toBe(0.02);
    expect(warn.bounceStatus).toBe("warning");
    expect(warn.status).toBe("warning");

    const crit = evaluateDeliverabilityStatus({
      sent: 100,
      bounced: 5,
      complained: 0,
    });
    expect(crit.bounceRate).toBe(0.05);
    expect(crit.bounceStatus).toBe("critical");
    expect(crit.status).toBe("critical");
  });
});

describe("GET /v1/admin/metrics/deliverability", () => {
  it("returns 401 without auth", async () => {
    const res = await app.request("/v1/admin/metrics/deliverability");
    expect(res.status).toBe(401);
  });

  it("returns rates, verdicts, daily series, and per-template risk breakdown", async () => {
    const now = Date.now();
    const today = new Date(now - 60 * 60 * 1000);
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000);
    const todayIsoDate = today.toISOString().slice(0, 10);
    const twoDaysAgoIsoDate = twoDaysAgo.toISOString().slice(0, 10);

    const healthyTpl = `${RUN}-healthy-welcome`;
    const riskyTpl = `${RUN}-risky-blast`;

    // Baseline before seeding our batch
    const beforeRes = await app.request(
      "/v1/admin/metrics/deliverability?days=30",
      { headers: AUTH_HEADER },
    );
    expect(beforeRes.status).toBe(200);
    const beforeBody = await beforeRes.json();

    // Seed 20 healthy sends on twoDaysAgo + 20 risky sends on today (2 bounced = 10%, 1 complained = 5%)
    const rows: Array<typeof emailSends.$inferInsert> = [];
    for (let i = 0; i < 20; i++) {
      rows.push({
        templateKey: healthyTpl,
        fromEmail: "mail@hogsend.test",
        toEmail: `${RUN}-healthy-${i}@example.com`,
        subject: "Welcome",
        status: "delivered",
        createdAt: twoDaysAgo,
        sentAt: twoDaysAgo,
        deliveredAt: twoDaysAgo,
      });
    }
    for (let i = 0; i < 17; i++) {
      rows.push({
        templateKey: riskyTpl,
        fromEmail: "mail@hogsend.test",
        toEmail: `${RUN}-risky-ok-${i}@example.com`,
        subject: "Promo",
        status: "delivered",
        createdAt: today,
        sentAt: today,
        deliveredAt: today,
      });
    }
    for (let i = 0; i < 2; i++) {
      rows.push({
        templateKey: riskyTpl,
        fromEmail: "mail@hogsend.test",
        toEmail: `${RUN}-risky-bounce-${i}@example.com`,
        subject: "Promo",
        status: "bounced",
        createdAt: today,
        sentAt: today,
        bouncedAt: today,
      });
    }
    rows.push({
      templateKey: riskyTpl,
      fromEmail: "mail@hogsend.test",
      toEmail: `${RUN}-risky-complaint@example.com`,
      subject: "Promo",
      status: "complained",
      createdAt: today,
      sentAt: today,
      deliveredAt: today,
      complainedAt: today,
    });

    await db.insert(emailSends).values(rows);
    await db.insert(emailPreferences).values({
      userId: `${RUN}-unsub-1`,
      email: `${RUN}-unsub-1@example.com`,
      unsubscribedAll: true,
      suppressed: false,
    });

    const res = await app.request("/v1/admin/metrics/deliverability?days=30", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.windowDays).toBe(30);
    expect(body.thresholds).toEqual(DELIVERABILITY_THRESHOLDS);

    // Summary delta matches seeded batch (40 sent, 38 delivered, 2 bounced, 1 complained, +1 unsub)
    expect(body.summary.sent - beforeBody.summary.sent).toBe(40);
    expect(body.summary.delivered - beforeBody.summary.delivered).toBe(38);
    expect(body.summary.bounced - beforeBody.summary.bounced).toBe(2);
    expect(body.summary.complained - beforeBody.summary.complained).toBe(1);
    expect(body.summary.unsubscribed - beforeBody.summary.unsubscribed).toBe(1);
    expect(body.rolling7d.sent - beforeBody.rolling7d.sent).toBe(40);

    // Daily series is chronologically ordered and contains both seeded dates
    const dates: string[] = body.daily.map((d: { date: string }) => d.date);
    expect([...dates].sort()).toEqual(dates);
    expect(dates).toContain(todayIsoDate);
    expect(dates).toContain(twoDaysAgoIsoDate);

    // Template breakdown includes both templates with exact rates & statuses, risky ranked ahead of healthy
    const riskyRow = body.templates.find(
      (t: { templateKey: string }) => t.templateKey === riskyTpl,
    );
    const healthyRow = body.templates.find(
      (t: { templateKey: string }) => t.templateKey === healthyTpl,
    );
    expect(riskyRow).toBeDefined();
    expect(healthyRow).toBeDefined();
    expect(riskyRow).toMatchObject({
      templateKey: riskyTpl,
      sent: 20,
      delivered: 18,
      bounced: 2,
      complained: 1,
      bounceRate: 0.1,
      complaintRate: 0.05,
      status: "critical",
    });
    expect(healthyRow).toMatchObject({
      templateKey: healthyTpl,
      sent: 20,
      delivered: 20,
      bounced: 0,
      complained: 0,
      bounceRate: 0,
      complaintRate: 0,
      status: "healthy",
    });
    expect(body.templates.indexOf(riskyRow)).toBeLessThan(
      body.templates.indexOf(healthyRow),
    );

    // Query parameter days=7 works and out-of-range rejects
    const res7 = await app.request("/v1/admin/metrics/deliverability?days=7", {
      headers: AUTH_HEADER,
    });
    expect(res7.status).toBe(200);
    expect((await res7.json()).windowDays).toBe(7);

    const badRes = await app.request(
      "/v1/admin/metrics/deliverability?days=999",
      { headers: AUTH_HEADER },
    );
    expect(badRes.status).toBe(400);
  });
});

describe("surfaceDeliverabilityAlerts", () => {
  it("stays quiet when sent volume is below 10", async () => {
    await withCleanEmailSendsTx(async (tx) => {
      const now = new Date();
      const rows: Array<typeof emailSends.$inferInsert> = Array.from(
        { length: 5 },
        (_, i) => ({
          templateKey: `${RUN}-low-vol`,
          fromEmail: "mail@hogsend.test",
          toEmail: `${RUN}-low-${i}@example.com`,
          subject: "Low vol",
          status: i === 0 ? "complained" : "delivered",
          createdAt: now,
          sentAt: now,
          deliveredAt: now,
          complainedAt: i === 0 ? now : null,
        }),
      );
      await tx.insert(emailSends).values(rows);

      const logger = makeLogger();
      await surfaceDeliverabilityAlerts({
        db: tx,
        logger: logger as unknown as LoggerArg,
      });
      expect(logger.warn).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    });
  });

  it("logs warn at >= 0.1% complaints (below 0.3%)", async () => {
    await withCleanEmailSendsTx(async (tx) => {
      const now = new Date();
      // 1 complaint out of 500 sends = 0.2% (warning, below 0.3% critical)
      const rows: Array<typeof emailSends.$inferInsert> = Array.from(
        { length: 500 },
        (_, i) => ({
          templateKey: `${RUN}-warn-tpl`,
          fromEmail: "mail@hogsend.test",
          toEmail: `${RUN}-warn-${i}@example.com`,
          subject: "Warn check",
          status: i === 0 ? "complained" : "delivered",
          createdAt: now,
          sentAt: now,
          deliveredAt: now,
          complainedAt: i === 0 ? now : null,
        }),
      );
      await tx.insert(emailSends).values(rows);

      const logger = makeLogger();
      await surfaceDeliverabilityAlerts({
        db: tx,
        logger: logger as unknown as LoggerArg,
      });

      expect(logger.warn).toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
      const complaintWarn = logger.warn.mock.calls.find(
        (c) =>
          typeof c[0] === "string" &&
          c[0].toLowerCase().includes("complaint rate"),
      );
      expect(complaintWarn).toBeDefined();
      expect(complaintWarn?.[1]).toMatchObject({
        sent: 500,
        complained: 1,
        complaintRate: 0.002,
      });
    });
  });

  it("logs error at >= 0.3% complaints", async () => {
    await withCleanEmailSendsTx(async (tx) => {
      const now = new Date();
      // 1 complaint out of 200 sends = 0.5% (>= 0.3% critical)
      const rows: Array<typeof emailSends.$inferInsert> = Array.from(
        { length: 200 },
        (_, i) => ({
          templateKey: `${RUN}-crit-tpl`,
          fromEmail: "mail@hogsend.test",
          toEmail: `${RUN}-crit-${i}@example.com`,
          subject: "Crit check",
          status: i === 0 ? "complained" : "delivered",
          createdAt: now,
          sentAt: now,
          deliveredAt: now,
          complainedAt: i === 0 ? now : null,
        }),
      );
      await tx.insert(emailSends).values(rows);

      const logger = makeLogger();
      await surfaceDeliverabilityAlerts({
        db: tx,
        logger: logger as unknown as LoggerArg,
      });

      expect(logger.error).toHaveBeenCalled();
      const complaintErr = logger.error.mock.calls.find(
        (c) =>
          typeof c[0] === "string" &&
          c[0].toLowerCase().includes("complaint rate"),
      );
      expect(complaintErr).toBeDefined();
      expect(complaintErr?.[1]).toMatchObject({
        sent: 200,
        complained: 1,
        complaintRate: 0.005,
      });
    });
  });
});
