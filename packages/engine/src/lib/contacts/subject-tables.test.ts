import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bucketMemberships,
  emailPreferences,
  emailSends,
  journeyStates,
  userEvents,
} from "@hogsend/db";
import {
  contactKey,
  foldLayer,
  normalizeEmail,
  normalizeEmailOrNull,
  pickSurvivor,
  projectPublicContact,
  stripNulls,
} from "./serialization.js";
import { CONTACT_HISTORY_TABLES } from "./subject-tables.js";
import type { ContactRow } from "./types.js";

function makeContact(overrides: Partial<ContactRow> = {}): ContactRow {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "00000000-0000-4000-8000-000000000001",
    externalId: null,
    anonymousId: null,
    email: null,
    phone: null,
    discordId: null,
    properties: {},
    organizationId: null,
    timezone: null,
    source: null,
    sourcedAt: null,
    firstSeenAt: now,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

describe("lib/contacts modular helpers", () => {
  it("lists all five contact-owned history tables in CONTACT_HISTORY_TABLES", () => {
    assert.deepEqual(CONTACT_HISTORY_TABLES, [
      userEvents,
      emailSends,
      journeyStates,
      bucketMemberships,
      emailPreferences,
    ]);
  });

  it("derives canonical contactKey as externalId ?? anonymousId ?? id", () => {
    assert.equal(
      contactKey(
        makeContact({
          id: "row-1",
          anonymousId: "anon-1",
          externalId: "usr-1",
        }),
      ),
      "usr-1",
    );
    assert.equal(
      contactKey(makeContact({ id: "row-1", anonymousId: "anon-1" })),
      "anon-1",
    );
    assert.equal(contactKey(makeContact({ id: "row-1" })), "row-1");
  });

  it("pickSurvivor prefers identified > oldest firstSeenAt > lowest id", () => {
    const anonOld = makeContact({
      id: "00000000-0000-4000-8000-000000000001",
      anonymousId: "anon-old",
      firstSeenAt: new Date("2025-01-01T00:00:00.000Z"),
    });
    const identNew = makeContact({
      id: "00000000-0000-4000-8000-000000000002",
      externalId: "usr-new",
      firstSeenAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    const { survivor, losers } = pickSurvivor([anonOld, identNew]);
    assert.equal(survivor.id, identNew.id);
    assert.deepEqual(
      losers.map((r) => r.id),
      [anonOld.id],
    );
  });

  it("foldLayer deep-merges discord/telegram while keeping siblings shallow", () => {
    const folded = foldLayer(
      {
        plan: "free",
        nested: { a: 1 },
        discord: { username: "doug", joined: true },
      },
      {
        plan: "pro",
        nested: { b: 2 },
        discord: { last_seen: "2026-01-02" },
      },
    );
    assert.deepEqual(folded, {
      plan: "pro",
      nested: { b: 2 },
      discord: { username: "doug", joined: true, last_seen: "2026-01-02" },
    });
  });

  it("stripNulls clears explicit null keys", () => {
    assert.deepEqual(stripNulls({ plan: "pro", trial: null, seats: 5 }), {
      plan: "pro",
      seats: 5,
    });
  });

  it("normalizes email addresses and projects public contact traits", () => {
    assert.equal(normalizeEmail("  Doug@Example.COM "), "doug@example.com");
    assert.equal(normalizeEmailOrNull(null), null);

    const row = makeContact({
      externalId: "usr-1",
      email: "doug@example.com",
      properties: { plan: "pro", secret: "nope" },
    });
    assert.deepEqual(
      projectPublicContact(row, {
        publicProperties: ["plan"],
        exposeEmail: false,
      }),
      { identified: true, traits: { plan: "pro" } },
    );
    assert.deepEqual(
      projectPublicContact(null, {
        publicProperties: ["plan"],
        exposeEmail: true,
      }),
      { identified: false, traits: {}, email: null },
    );
  });
});
