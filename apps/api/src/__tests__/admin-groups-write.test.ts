/**
 * PRD 20 — Admin Groups write routes (`POST /`, `PATCH /{groupType}/{groupKey}`,
 * `DELETE /{groupType}/{groupKey}`, `POST /{groupType}/{groupKey}/members`,
 * `DELETE /{groupType}/{groupKey}/members/{contactId}`).
 *
 * Uses `app.request()` directly against the Hono app backed by real Postgres,
 * with Hatchet mocked via the container override seam.
 */
import type { HogsendClient } from "@hogsend/engine";
import { afterAll, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL =
  process.env.HOGSEND_TEST_DATABASE_URL ??
  "postgresql://growthhog:growthhog@localhost:5434/growthhog";

const { createApp, createHogsendClient } = await import("@hogsend/engine");
const { contacts, groups } = await import("@hogsend/db");
const { eq, like } = await import("drizzle-orm");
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

const AUTH_HEADER = {
  Authorization: `Bearer ${process.env.ADMIN_API_KEY}`,
  "Content-Type": "application/json",
};

const RUN = `agw-${Date.now()}`;
const TYPE = `${RUN}-company`;
const KEY_MAIN = `${RUN}-acme.com`;
const KEY_DELETE = `${RUN}-to-delete.com`;

let contactAId = "";
let contactBId = "";

afterAll(async () => {
  await db.delete(contacts).where(like(contacts.externalId, `${RUN}%`));
  await db.delete(groups).where(like(groups.groupKey, `${RUN}%`));
});

async function seedContacts() {
  const [a, b] = await db
    .insert(contacts)
    .values([
      { externalId: `${RUN}-u1`, email: `${RUN}-u1@example.com` },
      { externalId: `${RUN}-u2`, email: `${RUN}-u2@example.com` },
    ])
    .returning();
  if (!a || !b) throw new Error("failed to seed contacts");
  contactAId = a.id;
  contactBId = b.id;
}

await seedContacts();

describe("POST /v1/admin/groups", () => {
  it("401s without auth", async () => {
    const res = await app.request("/v1/admin/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupType: TYPE, groupKey: KEY_MAIN }),
    });
    expect(res.status).toBe(401);
  });

  it("creates a group and returns 201 with serialized group", async () => {
    const res = await app.request("/v1/admin/groups", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({
        groupType: TYPE,
        groupKey: KEY_MAIN,
        displayName: "Acme Corp",
        properties: { plan: "pro", seats: 12, active: true },
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.group.groupType).toBe(TYPE);
    expect(body.group.groupKey).toBe(KEY_MAIN);
    expect(body.group.displayName).toBe("Acme Corp");
    expect(body.group.properties).toEqual({
      plan: "pro",
      seats: 12,
      active: true,
    });
    expect(body.group.memberCount).toBe(0);
    expect(body.group.revenueTotals).toEqual([]);
  });

  it("upserts an existing group on duplicate (groupType, groupKey) and merges properties", async () => {
    const res = await app.request("/v1/admin/groups", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({
        groupType: TYPE,
        groupKey: KEY_MAIN,
        properties: { seats: 25, region: "eu" },
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.group.displayName).toBe("Acme Corp");
    expect(body.group.properties).toEqual({
      plan: "pro",
      seats: 25,
      active: true,
      region: "eu",
    });
  });

  it("still resolves GET /v1/admin/groups/types after write routes are registered", async () => {
    const res = await app.request("/v1/admin/groups/types", {
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.types.some((t: { groupType: string }) => t.groupType === TYPE),
    ).toBe(true);
  });
});

describe("PATCH /v1/admin/groups/{groupType}/{groupKey}", () => {
  it("merges properties and updates displayName by default", async () => {
    const res = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}`,
      {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({
          displayName: "Acme Holdings",
          properties: { plan: "enterprise", region: null },
        }),
      },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.group.displayName).toBe("Acme Holdings");
    expect(body.group.properties).toEqual({
      plan: "enterprise",
      seats: 25,
      active: true,
    });
  });

  it("replaces properties wholesale when replaceProperties is true", async () => {
    const res = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}`,
      {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({
          properties: { tier: "gold" },
          replaceProperties: true,
        }),
      },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.group.properties).toEqual({ tier: "gold" });
  });

  it("404s for an unknown group", async () => {
    const res = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/missing-group`,
      {
        method: "PATCH",
        headers: AUTH_HEADER,
        body: JSON.stringify({ displayName: "Nope" }),
      },
    );
    expect(res.status).toBe(404);
  });
});

describe("POST & DELETE /v1/admin/groups/{groupType}/{groupKey}/members", () => {
  it("adds a contact member with optional role and increments memberCount", async () => {
    const addRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}/members`,
      {
        method: "POST",
        headers: AUTH_HEADER,
        body: JSON.stringify({ contactId: contactAId, role: "owner" }),
      },
    );
    expect(addRes.status).toBe(201);
    const addBody = await addRes.json();
    expect(addBody.created).toBe(true);
    expect(addBody.membership.contactId).toBe(contactAId);
    expect(addBody.membership.role).toBe("owner");

    // Adding the same contact again is idempotent (created: false)
    const repeatRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}/members`,
      {
        method: "POST",
        headers: AUTH_HEADER,
        body: JSON.stringify({ contactId: contactAId }),
      },
    );
    expect(repeatRes.status).toBe(201);
    const repeatBody = await repeatRes.json();
    expect(repeatBody.created).toBe(false);

    // Detail reflects the new member
    const detailRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}`,
      { headers: AUTH_HEADER },
    );
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json();
    expect(detailBody.group.memberCount).toBe(1);
    expect(detailBody.group.recentMembers[0].contactId).toBe(contactAId);
  });

  it("404s when adding a member to a nonexistent group without minting an orphan group", async () => {
    const orphanKey = `${RUN}-never-created`;
    const res = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(orphanKey)}/members`,
      {
        method: "POST",
        headers: AUTH_HEADER,
        body: JSON.stringify({ contactId: contactAId }),
      },
    );
    expect(res.status).toBe(404);

    // Confirm no orphan group was created
    const rows = await db
      .select()
      .from(groups)
      .where(eq(groups.groupKey, orphanKey));
    expect(rows).toHaveLength(0);
  });

  it("404s when adding a nonexistent contact to an existing group", async () => {
    const res = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}/members`,
      {
        method: "POST",
        headers: AUTH_HEADER,
        body: JSON.stringify({
          contactId: "00000000-0000-0000-0000-000000000000",
        }),
      },
    );
    expect(res.status).toBe(404);
  });

  it("removes a member and returns removed: true, then removed: false if already absent", async () => {
    const delRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}/members/${contactAId}`,
      {
        method: "DELETE",
        headers: AUTH_HEADER,
      },
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ removed: true });

    const delAgain = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}/members/${contactBId}`,
      {
        method: "DELETE",
        headers: AUTH_HEADER,
      },
    );
    expect(delAgain.status).toBe(200);
    expect(await delAgain.json()).toEqual({ removed: false });

    const detailRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_MAIN)}`,
      { headers: AUTH_HEADER },
    );
    const detailBody = await detailRes.json();
    expect(detailBody.group.memberCount).toBe(0);
  });
});

describe("DELETE /v1/admin/groups/{groupType}/{groupKey}", () => {
  it("soft-deletes an existing group so subsequent reads/writes 404", async () => {
    const createRes = await app.request("/v1/admin/groups", {
      method: "POST",
      headers: AUTH_HEADER,
      body: JSON.stringify({
        groupType: TYPE,
        groupKey: KEY_DELETE,
        displayName: "Ephemeral Inc",
      }),
    });
    expect(createRes.status).toBe(201);

    const delRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_DELETE)}`,
      {
        method: "DELETE",
        headers: AUTH_HEADER,
      },
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });

    // Confirm deletedAt is set in DB (soft delete, not hard delete)
    const rows = await db
      .select()
      .from(groups)
      .where(eq(groups.groupKey, KEY_DELETE));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.deletedAt).not.toBeNull();

    // Subsequent GET and DELETE 404
    const getRes = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_DELETE)}`,
      { headers: AUTH_HEADER },
    );
    expect(getRes.status).toBe(404);

    const delAgain = await app.request(
      `/v1/admin/groups/${encodeURIComponent(TYPE)}/${encodeURIComponent(KEY_DELETE)}`,
      { method: "DELETE", headers: AUTH_HEADER },
    );
    expect(delAgain.status).toBe(404);
  });
});
