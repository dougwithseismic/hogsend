/**
 * PRD 12 (lock-free warm resolve + concurrent post-store hooks) and
 * PRD 14 (#629 — `allowMerge: "never-identified-pair"` shared-browser guard).
 */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { countQueries, describeStatements } from "./query-counter.js";

process.env.DATABASE_URL =
  process.env.HOGSEND_TEST_DATABASE_URL ??
  "postgresql://growthhog:growthhog@localhost:5434/growthhog";
process.env.OUTBOUND_ENDPOINT_CACHE_TTL_MS = "30000";

const { hatchetMock } = vi.hoisted(() => {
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
        runNoWait: vi.fn(),
      })),
      events: { push: vi.fn() },
      runs: { cancel: vi.fn(), get: vi.fn() },
      worker: vi.fn(),
    },
  });
  return { hatchetMock: factory };
});
vi.mock("../../../../packages/engine/src/lib/hatchet.ts", () => hatchetMock());
vi.mock("../lib/hatchet.js", () => hatchetMock());

const { apiKeys, contactAliases, contacts, emailPreferences, userEvents } =
  await import("@hogsend/db");
const { eq, like, or } = await import("drizzle-orm");
const {
  createApp,
  createHogsendClient,
  generateUserToken,
  hatchet,
  ingestEvent,
  resolveOrCreateContact,
} = await import("@hogsend/engine");
type EmailProvider = import("@hogsend/engine").EmailProvider;
const { templates } = await import("../emails/index.js");
const { lists } = await import("../lists/index.js");

const fakeProvider: EmailProvider = {
  meta: { id: "resend", name: "Fake Resend" },
  send: async () => ({ id: `msg-${randomUUID()}` }),
  sendBatch: async () => ({ results: [] }),
  verifyWebhook: () => {
    throw new Error("unused");
  },
  parseWebhook: () => {
    throw new Error("unused");
  },
};

const container = createHogsendClient({
  email: { provider: fakeProvider, templates },
  lists,
});
const { db, registry, logger, dbClient } = container;
const app = createApp(container);

const RUN = `prd1214-${randomUUID().slice(0, 8)}`;
const uid = (label: string) => `${RUN}-${label}`;
const mail = (label: string) => `${RUN}-${label}@example.com`;

const ALL_KINDS = ["external", "email", "anonymous", "discord"] as const;
const createdKeyIds: string[] = [];

function signUserToken(userId: string): string {
  return generateUserToken({
    secret: process.env.BETTER_AUTH_SECRET ?? "",
    userId,
  });
}

afterAll(async () => {
  const key = `${RUN}-%`;
  await db.delete(userEvents).where(like(userEvents.userId, key));
  await db
    .delete(emailPreferences)
    .where(
      or(like(emailPreferences.email, key), like(emailPreferences.userId, key)),
    );
  const owned = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      or(
        like(contacts.externalId, key),
        like(contacts.anonymousId, key),
        like(contacts.email, key),
      ),
    );
  for (const row of owned) {
    await db.delete(contactAliases).where(eq(contactAliases.contactId, row.id));
    await db.delete(contacts).where(eq(contacts.id, row.id));
  }
  for (const keyId of createdKeyIds) {
    await db.delete(apiKeys).where(eq(apiKeys.id, keyId));
  }
  await dbClient.end({ timeout: 5 }).catch(() => {});
});

describe("PRD 12 (B1) — lock-free warm resolve fast path", () => {
  it("resolves a warm returning contact with zero advisory locks and zero transaction statements", async () => {
    const userId = uid("warm-fast");
    const email = mail("warm-fast");
    const created = await resolveOrCreateContact({ db, userId, email });

    // Warm-up event ensures caches are primed.
    await ingestEvent({
      db,
      registry,
      hatchet,
      logger,
      event: {
        event: `${RUN}.warmup`,
        userId,
        userEmail: "",
        eventProperties: {},
      },
    });

    const beforeRow = (
      await db.select().from(contacts).where(eq(contacts.id, created.id))
    )[0];
    expect(beforeRow).toBeDefined();

    const counted = await countQueries(dbClient, () =>
      ingestEvent({
        db,
        registry,
        hatchet,
        logger,
        event: {
          event: `${RUN}.pageview`,
          userId,
          userEmail: "",
          eventProperties: {},
        },
      }),
    );

    const listing = describeStatements(counted.statements);
    expect(counted.result.stored).toBe(true);
    expect(counted.result.contactKey).toBe(userId);
    expect(
      counted.statements.filter((s) => s.sql.includes("pg_advisory_xact_lock")),
      listing,
    ).toHaveLength(0);
    expect(
      counted.statements.filter((s) => /^(begin|commit)$/i.test(s.sql.trim())),
      listing,
    ).toHaveLength(0);
    // Warm ingest dropped from 10 (PRD 09) to <= 7 without tx/lock/alias-upsert.
    expect(counted.count, listing).toBeLessThanOrEqual(7);

    const afterRow = (
      await db.select().from(contacts).where(eq(contacts.id, created.id))
    )[0];
    expect(afterRow?.lastSeenAt).toBeTruthy();
  });

  it("falls back to the transactional locked path when properties are patched or orphan history exists", async () => {
    const userId = uid("warm-fallback");
    const created = await resolveOrCreateContact({
      db,
      userId,
      email: mail("warm-fallback"),
    });

    // 1. Property patch takes the locked path and merges properties cleanly.
    const patched = await resolveOrCreateContact({
      db,
      userId,
      contactProperties: { tier: "enterprise" },
    });
    expect(patched.id).toBe(created.id);
    const afterPatch = (
      await db.select().from(contacts).where(eq(contacts.id, created.id))
    )[0];
    expect((afterPatch?.properties as Record<string, unknown>)?.tier).toBe(
      "enterprise",
    );

    // 2. Pre-existing orphan event under userId triggers fallback & adoption.
    await db
      .insert(userEvents)
      .values({ userId, event: `${RUN}.orphan-fallback`, contactId: null });
    await resolveOrCreateContact({ db, userId });
    const adoptedRows = await db
      .select({ contactId: userEvents.contactId })
      .from(userEvents)
      .where(eq(userEvents.userId, userId));
    expect(adoptedRows.every((r) => r.contactId === created.id)).toBe(true);
  });
});

describe('PRD 14 (#629) — allowMerge: "never-identified-pair"', () => {
  it("refuses to merge two existing identified contacts sharing a browser anonymousId", async () => {
    const userA = uid("alice");
    const userB = uid("bob");
    const sharedAnon = uid("shared-browser");

    // Person A signs in on browser V — claims V onto A's identified contact.
    const contactA = await resolveOrCreateContact({
      db,
      userId: userA,
      email: mail("alice"),
      anonymousId: sharedAnon,
      contactProperties: { owner: "alice" },
    });
    // Person B already has their own identified contact.
    const contactB = await resolveOrCreateContact({
      db,
      userId: userB,
      email: mail("bob"),
      contactProperties: { owner: "bob" },
    });

    // Person B signs in on browser V without `reset()`.
    const result = await resolveOrCreateContact({
      db,
      userId: userB,
      anonymousId: sharedAnon,
      contactProperties: { lastLoginBrowser: "shared" },
      policy: {
        create: "on-miss",
        allowMerge: "never-identified-pair",
        trustedKinds: ALL_KINDS,
      },
    });

    expect(result.id).toBe(contactB.id);
    expect(result.resolvedKey).toBe(userB);
    expect(result.merged).toBe(false);
    expect(result.mergedIdentifiedKeys).toEqual([userA]);

    // Both contacts stay live and completely separate.
    const [rowA] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, contactA.id));
    const [rowB] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, contactB.id));
    expect(rowA?.deletedAt).toBeNull();
    expect(rowA?.externalId).toBe(userA);
    expect(rowA?.anonymousId).toBe(sharedAnon);
    expect((rowA?.properties as Record<string, unknown>)?.owner).toBe("alice");
    expect(
      (rowA?.properties as Record<string, unknown>)?.lastLoginBrowser,
    ).toBeUndefined();

    expect(rowB?.deletedAt).toBeNull();
    expect(rowB?.externalId).toBe(userB);
    expect(rowB?.anonymousId).toBeNull();
    expect((rowB?.properties as Record<string, unknown>)?.owner).toBe("bob");
    expect(
      (rowB?.properties as Record<string, unknown>)?.lastLoginBrowser,
    ).toBe("shared");
  });

  it("creates a separate contact when a brand-new user signs up on an identified user's browser", async () => {
    const userA = uid("existing-a");
    const userB = uid("brand-new-b");
    const sharedAnon = uid("shared-browser-2");

    const contactA = await resolveOrCreateContact({
      db,
      userId: userA,
      email: mail("existing-a"),
      anonymousId: sharedAnon,
      contactProperties: { role: "host" },
    });

    const result = await resolveOrCreateContact({
      db,
      userId: userB,
      anonymousId: sharedAnon,
      contactProperties: { role: "guest" },
      policy: {
        create: "on-miss",
        allowMerge: "never-identified-pair",
        trustedKinds: ALL_KINDS,
      },
    });

    expect(result.created).toBe(true);
    expect(result.merged).toBe(false);
    expect(result.id).not.toBe(contactA.id);
    expect(result.resolvedKey).toBe(userB);
    expect(result.mergedIdentifiedKeys).toEqual([userA]);

    const [rowA] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, contactA.id));
    const [rowB] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, result.id));

    expect(rowA?.deletedAt).toBeNull();
    expect(rowA?.externalId).toBe(userA);
    expect(rowA?.anonymousId).toBe(sharedAnon);
    expect((rowA?.properties as Record<string, unknown>)?.role).toBe("host");

    expect(rowB?.deletedAt).toBeNull();
    expect(rowB?.externalId).toBe(userB);
    expect(rowB?.anonymousId).toBeNull();
    expect((rowB?.properties as Record<string, unknown>)?.role).toBe("guest");
  });

  it("still merges an anonymous-only contact into an identified contact on signup", async () => {
    const userId = uid("signup-ok");
    const anonId = uid("anon-ok");

    // Pre-signup anonymous browsing creates an anonymous-only contact.
    const anonContact = await resolveOrCreateContact({
      db,
      anonymousId: anonId,
      contactProperties: { landingPage: "/pricing" },
    });
    // Existing identified contact without anonId.
    const knownContact = await resolveOrCreateContact({
      db,
      userId,
      email: mail("signup-ok"),
    });

    const result = await resolveOrCreateContact({
      db,
      userId,
      anonymousId: anonId,
      policy: {
        create: "on-miss",
        allowMerge: "never-identified-pair",
        trustedKinds: ALL_KINDS,
      },
    });

    expect(result.merged).toBe(true);
    expect(result.id).toBe(knownContact.id);
    expect(result.resolvedKey).toBe(userId);
    expect(result.mergedKeys).toContain(anonId);
    expect(result.mergedIdentifiedKeys).toBeUndefined();

    const [loser] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, anonContact.id));
    expect(loser?.deletedAt).not.toBeNull();
  });

  it("protects browser sign-in on PUT /v1/contacts and POST /v1/events with pk_ + userToken", async () => {
    // Mint a publishable key via Admin API.
    const keyRes = await app.request("/v1/admin/api-keys", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.ADMIN_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `${RUN}-pk`,
        publishable: true,
        allowedOrigins: ["https://shared-kiosk.example.com"],
      }),
    });
    expect(keyRes.status).toBe(201);
    const keyBody = (await keyRes.json()) as { id: string; key: string };
    createdKeyIds.push(keyBody.id);

    const userA = uid("kiosk-a");
    const userB = uid("kiosk-b");
    const kioskAnon = uid("kiosk-anon");

    // Person A identifies on the shared browser via publishable key + userToken.
    const resA = await app.request("/v1/contacts", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${keyBody.key}`,
        Origin: "https://shared-kiosk.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        userId: userA,
        anonymousId: kioskAnon,
        userToken: signUserToken(userA),
      }),
    });
    expect(resA.status).toBe(200);
    const bodyA = (await resA.json()) as { id: string };

    // Person B signs in on the SAME browser without `reset()`.
    const resB = await app.request("/v1/contacts", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${keyBody.key}`,
        Origin: "https://shared-kiosk.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        userId: userB,
        anonymousId: kioskAnon,
        userToken: signUserToken(userB),
      }),
    });
    expect(resB.status).toBe(200);
    const bodyB = (await resB.json()) as { id: string; created: boolean };
    expect(bodyB.id).not.toBe(bodyA.id);
    expect(bodyB.created).toBe(true);

    // Person B fires an event from the same shared browser — lands strictly on B.
    const evB = await app.request("/v1/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${keyBody.key}`,
        Origin: "https://shared-kiosk.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `${RUN}.kiosk_action`,
        userId: userB,
        anonymousId: kioskAnon,
        userToken: signUserToken(userB),
      }),
    });
    expect(evB.status).toBe(202);

    const [rowA] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, bodyA.id));
    const [rowB] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, bodyB.id));
    expect(rowA?.deletedAt).toBeNull();
    expect(rowB?.deletedAt).toBeNull();
    expect(rowA?.externalId).toBe(userA);
    expect(rowB?.externalId).toBe(userB);
  });
});
