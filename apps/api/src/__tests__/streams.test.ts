import type { HogsendClient } from "@hogsend/engine";
import { afterAll, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL =
  process.env.HOGSEND_TEST_DATABASE_URL ??
  "postgresql://growthhog:growthhog@localhost:5434/growthhog";
process.env.ADMIN_API_KEY = process.env.ADMIN_API_KEY ?? "test-admin-key";

const { createApp, createHogsendClient } = await import("@hogsend/engine");
const { apiKeys, contacts, groupMemberships, groups, streams, userEvents } =
  await import("@hogsend/db");
const { inArray, like } = await import("drizzle-orm");
const { journeys } = await import("../journeys/index.js");
const { conversions } = await import("../conversions/index.js");
const { templates } = await import("../emails/index.js");
const { lists } = await import("../lists/index.js");

const mockHatchet = {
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
  runs: { cancel: vi.fn(), get: vi.fn() },
  worker: vi.fn(),
} as unknown as HogsendClient["hatchet"];

const container = createHogsendClient({
  journeys,
  conversions,
  lists,
  email: { templates },
  overrides: { hatchet: mockHatchet },
});
const app = createApp(container);
const { db } = container;

const ADMIN_KEY = process.env.ADMIN_API_KEY ?? "test-admin-key";
const RUN = `st-${Date.now()}`;
const createdStreamIds: string[] = [];
const createdKeyIds: string[] = [];

function adminHeaders(extra: Record<string, string> = {}) {
  return {
    authorization: `Bearer ${ADMIN_KEY}`,
    "content-type": "application/json",
    ...extra,
  };
}

afterAll(async () => {
  if (createdStreamIds.length > 0) {
    await db
      .delete(userEvents)
      .where(inArray(userEvents.streamId, createdStreamIds));
    await db.delete(apiKeys).where(inArray(apiKeys.streamId, createdStreamIds));
    await db.delete(streams).where(inArray(streams.id, createdStreamIds));
  }
  if (createdKeyIds.length > 0) {
    await db.delete(apiKeys).where(inArray(apiKeys.id, createdKeyIds));
  }
  await db.delete(userEvents).where(like(userEvents.userId, `${RUN}%`));
  await db
    .delete(groupMemberships)
    .where(like(groupMemberships.role, `${RUN}%`));
  await db.delete(groups).where(like(groups.groupKey, `${RUN}%`));
  await db.delete(contacts).where(like(contacts.externalId, `${RUN}%`));
});

describe("PRD 18 — Multi-App Streams", () => {
  let appAId = "";
  let appBId = "";
  let appAKey = "";
  let universalPk = "";

  it("supports Stream CRUD, origin normalization, slug conflict 409, and archive/reuse", async () => {
    const slugA = `${RUN}-app-a`;
    const resA = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "App Alpha",
        slug: slugA,
        kind: "web",
        origins: ["https://alpha.example.com/", "https://alpha.example.com"],
        color: "#3b82f6",
      }),
    });
    expect(resA.status).toBe(201);
    const bodyA = (await resA.json()) as {
      stream: {
        id: string;
        slug: string;
        origins: string[];
        health: string;
        color: string;
      };
    };
    appAId = bodyA.stream.id;
    createdStreamIds.push(appAId);
    expect(bodyA.stream.slug).toBe(slugA);
    expect(bodyA.stream.origins).toEqual(["https://alpha.example.com"]);
    expect(bodyA.stream.health).toBe("waiting");

    // Duplicate live slug → 409
    const dup = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ name: "Dup", slug: slugA }),
    });
    expect(dup.status).toBe(409);

    // Invalid origin → 400
    const badOrigin = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "Bad",
        slug: `${RUN}-bad`,
        origins: ["ftp://nope.example.com"],
      }),
    });
    expect(badOrigin.status).toBe(400);

    // Create App B with no origins first to prove publishable key guard
    const slugB = `${RUN}-app-b`;
    const resB = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "App Beta",
        slug: slugB,
        kind: "web",
        origins: [],
        color: "#10b981",
      }),
    });
    expect(resB.status).toBe(201);
    appBId = ((await resB.json()) as { stream: { id: string } }).stream.id;
    createdStreamIds.push(appBId);

    const noOriginMint = await app.request(`/v1/admin/streams/${appBId}/key`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ publishable: true }),
    });
    expect(noOriginMint.status).toBe(400);

    // Patch App B to add its origin
    const patched = await app.request(`/v1/admin/streams/${appBId}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ origins: ["https://beta.example.com"] }),
    });
    expect(patched.status).toBe(200);
    expect(
      ((await patched.json()) as { stream: { origins: string[] } }).stream
        .origins,
    ).toEqual(["https://beta.example.com"]);

    // Temporary stream archive + slug reuse
    const tempSlug = `${RUN}-temp`;
    const createdTemp = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ name: "Temp", slug: tempSlug }),
    });
    const tempId = ((await createdTemp.json()) as { stream: { id: string } })
      .stream.id;
    createdStreamIds.push(tempId);

    const archived = await app.request(`/v1/admin/streams/${tempId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    expect(archived.status).toBe(200);

    // Re-creating the archived slug succeeds
    const recreated = await app.request("/v1/admin/streams", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ name: "Temp v2", slug: tempSlug }),
    });
    expect(recreated.status).toBe(201);
    const temp2Id = ((await recreated.json()) as { stream: { id: string } })
      .stream.id;
    createdStreamIds.push(temp2Id);
    await app.request(`/v1/admin/streams/${temp2Id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  });

  it("attributes events via stream-bound pk_ key, universal Origin match, and explicit slug", async () => {
    // Mint a stream-bound publishable key for App A
    const mintA = await app.request(`/v1/admin/streams/${appAId}/key`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ publishable: true }),
    });
    expect(mintA.status).toBe(201);
    const mintBody = (await mintA.json()) as {
      id: string;
      key: string;
      streamId: string;
    };
    appAKey = mintBody.key;
    createdKeyIds.push(mintBody.id);
    expect(mintBody.streamId).toBe(appAId);
    expect(appAKey.startsWith("pk_live_")).toBe(true);

    // Mint a global universal publishable key covering both origins
    const uniRes = await app.request("/v1/admin/api-keys", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: `${RUN}-universal`,
        publishable: true,
        allowedOrigins: [
          "https://alpha.example.com",
          "https://beta.example.com",
        ],
      }),
    });
    expect(uniRes.status).toBe(201);
    const uniBody = (await uniRes.json()) as { id: string; key: string };
    universalPk = uniBody.key;
    createdKeyIds.push(uniBody.id);

    // 1) Key-bound pk_ ingest → auto-stamps App A
    const ev1 = await app.request("/v1/events", {
      method: "POST",
      headers: {
        authorization: `Bearer ${appAKey}`,
        origin: "https://alpha.example.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "page.viewed",
        anonymousId: `${RUN}_anon_1`,
        eventProperties: { path: "/pricing" },
      }),
    });
    expect(ev1.status).toBe(202);

    // 2) Universal pk_ key from Beta's origin → auto-routes to App B by Origin
    const ev2 = await app.request("/v1/events", {
      method: "POST",
      headers: {
        authorization: `Bearer ${universalPk}`,
        origin: "https://beta.example.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "app.opened",
        anonymousId: `${RUN}_anon_2`,
      }),
    });
    expect(ev2.status).toBe(202);

    // 3) Server secret key with explicit stream slug + identified user + group
    const ev3 = await app.request("/v1/events", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "workspace.created",
        userId: `${RUN}_user_shared`,
        email: `${RUN}@example.com`,
        stream: `${RUN}-app-a`,
        groups: { company: `${RUN}-acme` },
      }),
    });
    expect(ev3.status).toBe(202);

    // Same person emits an event on App B via X-Hogsend-Stream header
    const ev4 = await app.request("/v1/events", {
      method: "POST",
      headers: adminHeaders({ "x-hogsend-stream": `${RUN}-app-b` }),
      body: JSON.stringify({
        name: "feature.used",
        userId: `${RUN}_user_shared`,
        groups: { company: `${RUN}-beta-co` },
      }),
    });
    expect(ev4.status).toBe(202);

    // Verify Events list filters by streamId and hydrates stream badge
    const listA = await app.request(`/v1/admin/events?streamId=${appAId}`, {
      headers: adminHeaders(),
    });
    expect(listA.status).toBe(200);
    const listABody = (await listA.json()) as {
      events: Array<{
        event: string;
        streamId: string | null;
        stream: {
          id: string;
          slug: string;
          name: string;
          color: string;
        } | null;
      }>;
      total: number;
    };
    expect(listABody.total).toBe(2);
    expect(listABody.events.every((e) => e.streamId === appAId)).toBe(true);
    expect(listABody.events[0]?.stream?.name).toBe("App Alpha");
    expect(listABody.events[0]?.stream?.color).toBe("#3b82f6");

    // Verify Contacts filter by streamId
    const contactsA = await app.request(
      `/v1/admin/contacts?streamId=${appAId}`,
      { headers: adminHeaders() },
    );
    expect(contactsA.status).toBe(200);
    const contactsABody = (await contactsA.json()) as {
      contacts: Array<{ id: string; externalId: string | null }>;
      total: number;
    };
    expect(contactsABody.total).toBe(1);
    const sharedContactId = contactsABody.contacts[0]?.id as string;
    expect(contactsABody.contacts[0]?.externalId).toBe(`${RUN}_user_shared`);

    // Verify Contact timeline carries stream badges across BOTH apps
    const tl = await app.request(
      `/v1/admin/contacts/${sharedContactId}/timeline`,
      { headers: adminHeaders() },
    );
    expect(tl.status).toBe(200);
    const tlBody = (await tl.json()) as {
      timeline: Array<{
        type: string;
        data: { event?: string; stream?: { name: string } | null };
      }>;
    };
    const streamNames = tlBody.timeline
      .filter((t) => t.type === "event")
      .map((t) => t.data.stream?.name);
    expect(streamNames).toContain("App Alpha");
    expect(streamNames).toContain("App Beta");

    // Verify Groups filter by streamId
    const groupsB = await app.request(`/v1/admin/groups?streamId=${appBId}`, {
      headers: adminHeaders(),
    });
    expect(groupsB.status).toBe(200);
    const groupsBBody = (await groupsB.json()) as {
      groups: Array<{ groupKey: string }>;
      total: number;
    };
    expect(groupsBBody.groups.map((g) => g.groupKey)).toEqual([
      `${RUN}-beta-co`,
    ]);

    // Verify Metrics overview accepts streamId
    const metricsA = await app.request(
      `/v1/admin/metrics/overview?streamId=${appAId}`,
      { headers: adminHeaders() },
    );
    expect(metricsA.status).toBe(200);
    const metricsABody = (await metricsA.json()) as { totalContacts: number };
    expect(metricsABody.totalContacts).toBe(1);

    // Verify Portfolio overview aggregates both streams accurately
    const portfolio = await app.request("/v1/admin/streams/overview", {
      headers: adminHeaders(),
    });
    expect(portfolio.status).toBe(200);
    const portfolioBody = (await portfolio.json()) as {
      totals: {
        streams: number;
        events24h: number;
        activeContacts24h: number;
      };
      streams: Array<{
        id: string;
        events24h: number;
        activeContacts24h: number;
        keyCount: number;
      }>;
    };
    const rowA = portfolioBody.streams.find((s) => s.id === appAId);
    const rowB = portfolioBody.streams.find((s) => s.id === appBId);
    expect(rowA?.events24h).toBe(2);
    expect(rowA?.activeContacts24h).toBe(2);
    expect(rowA?.keyCount).toBe(1);
    expect(rowB?.events24h).toBe(2);
    expect(rowB?.activeContacts24h).toBe(2);
  });
});
