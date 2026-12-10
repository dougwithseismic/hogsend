import type { EmailProvider, SendEmailOptions } from "@hogsend/core";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL =
  process.env.HOGSEND_TEST_DATABASE_URL ??
  "postgresql://growthhog:growthhog@localhost:5434/growthhog";

const { runNoWaitSpy, scheduleSpy, hatchetMock } = vi.hoisted(() => {
  const runNoWait = vi.fn(async (_input: { campaignId: string }) => ({}));
  const schedule = vi.fn(
    async (_at: Date, _input: { campaignId: string }) => ({}),
  );
  const factory = () => ({
    hatchet: {
      durableTask: vi.fn((config: Record<string, unknown>) => ({
        ...config,
        run: vi.fn(),
        runNoWait: vi.fn(),
        runAndWait: vi.fn(),
      })),
      task: vi.fn((config: Record<string, unknown>) => ({
        ...config,
        run: vi.fn(),
        runNoWait,
        schedule,
      })),
      events: { push: vi.fn() },
      runs: { cancel: vi.fn(), get: vi.fn() },
      worker: vi.fn(),
    },
  });
  return {
    runNoWaitSpy: runNoWait,
    scheduleSpy: schedule,
    hatchetMock: factory,
  };
});

vi.mock("../../../../packages/engine/src/lib/hatchet.ts", () => hatchetMock());
vi.mock("../lib/hatchet.js", () => hatchetMock());

const { campaigns } = await import("@hogsend/db");
const { eq, inArray } = await import("drizzle-orm");
const { createApp, createHogsendClient, defineBucket, defineList } =
  await import("@hogsend/engine");
const { templates } = await import("../emails/index.js");
const { productUpdates } = await import("../lists/index.js");

const fakeProvider: EmailProvider = {
  send: vi.fn(async (_opts: SendEmailOptions) => ({ id: "fake-resend-id" })),
  sendBatch: vi.fn(async () => ({ results: [] })),
  verifyWebhook: vi.fn(() => {
    throw new Error("not used");
  }),
  parseWebhook: vi.fn(() => {
    throw new Error("not used");
  }),
};

const RUN = `adm-cmp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const LIST_ID = `${RUN}-news`;
const BUCKET_ID = `${RUN}-vip`;

const newsList = defineList({
  id: LIST_ID,
  name: "Admin Campaign News",
  description: "Topic list for admin campaign creation tests.",
  defaultOptIn: false,
});

const vipBucket = defineBucket({
  meta: {
    id: BUCKET_ID,
    name: "Admin Campaign VIPs",
    enabled: true,
    criteria: {
      type: "property",
      property: "tier",
      operator: "eq",
      value: "vip",
    },
  },
});

const container = createHogsendClient({
  email: { provider: fakeProvider, templates },
  lists: [newsList, productUpdates],
  buckets: [vipBucket],
});
const app = createApp(container);
const { db } = container;

const ADMIN_HEADERS = {
  Authorization: `Bearer ${process.env.ADMIN_API_KEY}`,
  "Content-Type": "application/json",
};

const createdIds: string[] = [];

beforeEach(() => {
  runNoWaitSpy.mockClear();
  scheduleSpy.mockClear();
});

afterAll(async () => {
  if (createdIds.length > 0) {
    await db.delete(campaigns).where(inArray(campaigns.id, createdIds));
  }
});

describe("POST /v1/admin/campaigns", () => {
  it("returns 401 without admin auth", async () => {
    const res = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        list: LIST_ID,
        template: "marketing/product-update",
      }),
    });
    expect(res.status).toBe(401);
  });

  it("creates and immediately enqueues a list campaign", async () => {
    const res = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        name: "Immediate Launch Blast",
        list: LIST_ID,
        template: "marketing/product-update",
        subject: "Launch day is here",
        from: "updates@hogsend.com",
      }),
    });
    expect(res.status).toBe(202);
    const body = (await res.json()) as {
      campaignId: string;
      status: string;
      scheduledAt: string | null;
    };
    expect(body.campaignId).toBeTruthy();
    expect(body.status).toBe("queued");
    expect(body.scheduledAt).toBeNull();
    createdIds.push(body.campaignId);

    const [row] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, body.campaignId))
      .limit(1);
    expect(row).toBeDefined();
    expect(row?.name).toBe("Immediate Launch Blast");
    expect(row?.status).toBe("queued");
    expect(row?.audienceKind).toBe("list");
    expect(row?.audienceId).toBe(LIST_ID);
    expect(row?.templateKey).toBe("marketing/product-update");
    expect(row?.subject).toBe("Launch day is here");
    expect(row?.fromEmail).toBe("updates@hogsend.com");

    expect(runNoWaitSpy).toHaveBeenCalledTimes(1);
    expect(runNoWaitSpy).toHaveBeenCalledWith({ campaignId: body.campaignId });
    expect(scheduleSpy).not.toHaveBeenCalled();
  });

  it("creates and schedules a bucket campaign when sendAt is in the future", async () => {
    const future = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const res = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        name: "Scheduled VIP Drop",
        bucket: BUCKET_ID,
        template: "marketing/product-update",
        sendAt: future,
      }),
    });
    expect(res.status).toBe(202);
    const body = (await res.json()) as {
      campaignId: string;
      status: string;
      scheduledAt: string | null;
    };
    expect(body.campaignId).toBeTruthy();
    expect(body.status).toBe("scheduled");
    expect(body.scheduledAt).toBe(future);
    createdIds.push(body.campaignId);

    const [row] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, body.campaignId))
      .limit(1);
    expect(row?.status).toBe("scheduled");
    expect(row?.audienceKind).toBe("bucket");
    expect(row?.audienceId).toBe(BUCKET_ID);
    expect(row?.scheduledAt?.toISOString()).toBe(future);

    expect(scheduleSpy).toHaveBeenCalledTimes(1);
    expect(scheduleSpy.mock.calls[0]?.[1]).toEqual({
      campaignId: body.campaignId,
    });
    expect(runNoWaitSpy).not.toHaveBeenCalled();
  });

  it("rejects XOR violations (neither list nor bucket, or both) with 400", async () => {
    const neither = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        template: "marketing/product-update",
      }),
    });
    expect(neither.status).toBe(400);

    const both = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        list: LIST_ID,
        bucket: BUCKET_ID,
        template: "marketing/product-update",
      }),
    });
    expect(both.status).toBe(400);
  });

  it("rejects an unknown template with 400", async () => {
    const res = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        list: LIST_ID,
        template: "does-not-exist-template",
      }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Unknown template");
  });

  it("rejects stale sendAt with 400 and unknown audiences with 404", async () => {
    const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const pastRes = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        list: LIST_ID,
        template: "marketing/product-update",
        sendAt: stale,
      }),
    });
    expect(pastRes.status).toBe(400);

    const missingList = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        list: "no-such-list",
        template: "marketing/product-update",
      }),
    });
    expect(missingList.status).toBe(404);

    const missingBucket = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        bucket: "no-such-bucket",
        template: "marketing/product-update",
      }),
    });
    expect(missingBucket.status).toBe(404);
  });

  it("deduplicates retries by idempotencyKey", async () => {
    const key = `${RUN}-idem-1`;
    const first = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        name: "Idempotent Blast",
        list: LIST_ID,
        template: "marketing/product-update",
        idempotencyKey: key,
      }),
    });
    expect(first.status).toBe(202);
    const firstBody = (await first.json()) as { campaignId: string };
    createdIds.push(firstBody.campaignId);

    const second = await app.request("/v1/admin/campaigns", {
      method: "POST",
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        name: "Idempotent Blast",
        list: LIST_ID,
        template: "marketing/product-update",
        idempotencyKey: key,
      }),
    });
    expect(second.status).toBe(202);
    const secondBody = (await second.json()) as { campaignId: string };
    expect(secondBody.campaignId).toBe(firstBody.campaignId);
  });
});
