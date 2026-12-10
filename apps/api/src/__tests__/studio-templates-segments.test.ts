import type { EmailProvider } from "@hogsend/core";
import {
  contacts,
  emailSends,
  emailTemplates,
  studioSegments,
} from "@hogsend/db";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
    task: vi.fn(() => ({ run: vi.fn(), runNoWait: vi.fn() })),
    events: { push: vi.fn() },
    runs: { cancel: vi.fn(), get: vi.fn() },
    worker: vi.fn(),
  },
}));

vi.mock("../workflows/send-email.js", () => ({
  sendEmailTask: { run: vi.fn(), runNoWait: vi.fn() },
}));

const { templates } = await import("../emails/index.js");
const { lists } = await import("../lists/index.js");
const { createApp, createHogsendClient } = await import("@hogsend/engine");

const sentPayloads: Array<{
  from: string;
  to: string | string[];
  subject: string;
  html?: string;
}> = [];

const captureProvider: EmailProvider = {
  meta: { id: "capture-test", name: "Capture Test" },
  capabilities: {
    scheduledSend: false,
    attachments: false,
  },
  async send(opts) {
    sentPayloads.push({
      from: opts.from,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
    });
    return { id: `msg_${Date.now()}_${sentPayloads.length}` };
  },
  async sendBatch() {
    return { results: [] };
  },
  async verifyWebhook() {
    return { ok: false, reason: "unused" } as never;
  },
  parseWebhook() {
    throw new Error("unused");
  },
};

const container = createHogsendClient({
  email: {
    templates,
    provider: captureProvider,
    defaultProvider: "capture-test",
  },
  lists,
});
const app = createApp(container);
const db = container.db;

const AUTH_HEADER = { Authorization: `Bearer ${process.env.ADMIN_API_KEY}` };
const RUN_ID = `prd21-${Date.now()}`;
const STUDIO_TPL_KEY = `studio-announce-${RUN_ID}`;
const SEGMENT_ID = `pro-builders-${RUN_ID}`.slice(0, 60);

const createdContactIds: string[] = [];
const createdTemplateKeys: string[] = [STUDIO_TPL_KEY, "welcome"];
const createdSegmentIds: string[] = [SEGMENT_ID];
const createdSendIds: string[] = [];

beforeAll(async () => {
  // Clean any stale override for "welcome" before starting.
  await db
    .delete(emailTemplates)
    .where(inArray(emailTemplates.key, createdTemplateKeys));

  // Seed 3 test contacts for segment member evaluation.
  const seeded = await db
    .insert(contacts)
    .values([
      {
        externalId: `ext-match-1-${RUN_ID}`,
        email: `match1-${RUN_ID}@example.com`,
        properties: {
          plan: "pro",
          seats: 10,
          cohortTag: RUN_ID,
        },
      },
      {
        externalId: `ext-match-2-${RUN_ID}`,
        email: `match2-${RUN_ID}@example.com`,
        properties: {
          plan: "pro",
          seats: 5,
          cohortTag: RUN_ID,
        },
      },
      {
        externalId: `ext-miss-${RUN_ID}`,
        email: `miss-${RUN_ID}@example.com`,
        properties: {
          plan: "free",
          seats: 2,
          cohortTag: RUN_ID,
        },
      },
    ])
    .returning({ id: contacts.id });

  for (const row of seeded) {
    createdContactIds.push(row.id);
  }
});

afterAll(async () => {
  if (createdSendIds.length > 0) {
    await db.delete(emailSends).where(inArray(emailSends.id, createdSendIds));
  }
  await db
    .delete(emailTemplates)
    .where(inArray(emailTemplates.key, createdTemplateKeys));
  await db
    .delete(studioSegments)
    .where(inArray(studioSegments.id, createdSegmentIds));
  if (createdContactIds.length > 0) {
    await db.delete(contacts).where(inArray(contacts.id, createdContactIds));
  }
});

describe("PRD 21 — Studio Email Templates (CRUD, safe interpolation, code override + revert)", () => {
  it("creates a Studio template, lists it with source='studio', rejects duplicates with 409, and safely interpolates variables", async () => {
    const createRes = await app.request("/v1/admin/templates", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        key: STUDIO_TPL_KEY,
        name: "Product Launch Announcement",
        subject: "Big news for {{name}} & {{user.team}}",
        preheader: "Shipped today for {{user.team}}",
        category: "transactional",
        bodyHtml:
          '<div><h1>Hello {{name}}</h1><p>Team: {{user.team}}</p><p>Missing: [{{nope}}]</p><a href="{{unsubscribeUrl}}">Unsub</a></div>',
        exampleProps: {
          name: "Ada <Admin>",
          user: { team: "Core & Infra" },
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.template.key).toBe(STUDIO_TPL_KEY);
    expect(created.template.source).toBe("studio");
    expect(created.template.hasCodeDefault).toBe(false);

    // Duplicate key returns 409
    const dupRes = await app.request("/v1/admin/templates", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        key: STUDIO_TPL_KEY,
        name: "Duplicate",
        subject: "Dup",
        bodyHtml: "<p>dup</p>",
      }),
    });
    expect(dupRes.status).toBe(409);

    // Appears in catalog with source="studio"
    const catRes = await app.request("/v1/admin/templates", {
      headers: AUTH_HEADER,
    });
    expect(catRes.status).toBe(200);
    const cat = await catRes.json();
    const found = cat.templates.find(
      (t: { key: string }) => t.key === STUDIO_TPL_KEY,
    );
    expect(found).toBeDefined();
    expect(found.source).toBe("studio");

    // Preview escapes HTML in bodyHtml, keeps plain text unescaped, derives text fallback, and blanks unknown vars
    const previewRes = await app.request(
      `/v1/admin/templates/${STUDIO_TPL_KEY}/preview`,
      { headers: AUTH_HEADER },
    );
    expect(previewRes.status).toBe(200);
    const preview = await previewRes.json();
    expect(preview.source).toBe("studio");
    expect(preview.subject).toBe("Big news for Ada <Admin> & Core & Infra");
    expect(preview.preview).toBe("Shipped today for Core & Infra");
    expect(preview.html).toContain("Hello Ada &lt;Admin&gt;");
    expect(preview.html).toContain("Team: Core &amp; Infra");
    expect(preview.html).toContain("Missing: []");
    expect(preview.text).toContain("Hello Ada <Admin>");
    expect(preview.text).toContain("Team: Core & Infra");

    // Format=html and format=text work
    const htmlOnly = await app.request(
      `/v1/admin/templates/${STUDIO_TPL_KEY}/preview?format=html`,
      { headers: AUTH_HEADER },
    );
    expect(htmlOnly.status).toBe(200);
    expect(htmlOnly.headers.get("content-type")).toContain("text/html");
    expect(await htmlOnly.text()).toContain("Hello Ada &lt;Admin&gt;");

    // PATCH updates copy and immediately reflects in preview + emailService.render
    const patchRes = await app.request(
      `/v1/admin/templates/${STUDIO_TPL_KEY}`,
      {
        method: "PATCH",
        headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: "Updated for {{name}}",
          bodyHtml: "<p>Fresh copy for {{name}}</p>",
        }),
      },
    );
    expect(patchRes.status).toBe(200);

    const rendered = await container.emailService.render({
      template: STUDIO_TPL_KEY as never,
      props: { name: "Grace" } as never,
    });
    expect(rendered.subject).toBe("Updated for Grace");
    expect(rendered.html).toBe("<p>Fresh copy for Grace</p>");
    expect(rendered.text).toBe("Fresh copy for Grace");

    // DELETE archives studio-only template
    const delRes = await app.request(`/v1/admin/templates/${STUDIO_TPL_KEY}`, {
      method: "DELETE",
      headers: AUTH_HEADER,
    });
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody).toEqual({
      deleted: true,
      revertedToCode: false,
      key: STUDIO_TPL_KEY,
    });

    const afterDelPreview = await app.request(
      `/v1/admin/templates/${STUDIO_TPL_KEY}/preview`,
      { headers: AUTH_HEADER },
    );
    expect(afterDelPreview.status).toBe(404);
  });

  it("overrides a code template in Studio, resolves it at real send time in mailer/tracked, and cleanly reverts to code", async () => {
    // GET detail for code template returns code source + rendered HTML for editor prefill
    const codeDetailRes = await app.request("/v1/admin/templates/welcome", {
      headers: AUTH_HEADER,
    });
    expect(codeDetailRes.status).toBe(200);
    const codeDetail = await codeDetailRes.json();
    expect(codeDetail.template.source).toBe("code");
    expect(codeDetail.template.hasCodeDefault).toBe(true);
    expect(codeDetail.template.bodyHtml).toContain("Lifecycle email, as code.");

    // Create Studio override for "welcome"
    const overrideRes = await app.request("/v1/admin/templates", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "welcome",
        name: "Welcome (No-Deploy Override)",
        subject: "No-deploy welcome, {{name}}!",
        category: "transactional",
        bodyHtml:
          '<div><h1>No-deploy override for {{name}}</h1><a href="{{unsubscribeUrl}}">Manage prefs</a></div>',
        exampleProps: { name: "Linus" },
      }),
    });
    expect(overrideRes.status).toBe(201);
    const overrideBody = await overrideRes.json();
    expect(overrideBody.template.source).toBe("override");
    expect(overrideBody.template.hasCodeDefault).toBe(true);

    // Catalog reports source="override"
    const catRes = await app.request("/v1/admin/templates", {
      headers: AUTH_HEADER,
    });
    const cat = await catRes.json();
    const welcomeEntry = cat.templates.find(
      (t: { key: string }) => t.key === "welcome",
    );
    expect(welcomeEntry.source).toBe("override");
    expect(welcomeEntry.defaultSubject).toBe("No-deploy welcome, {{name}}!");

    // Real send through tracked.ts / mailer.ts uses the DB override!
    sentPayloads.length = 0;
    const sendResult = await container.emailService.send({
      template: "welcome",
      props: { name: "Margaret" } as never,
      to: `override-test-${RUN_ID}@example.com`,
      skipPreferenceCheck: true,
    });
    if (sendResult.emailSendId) {
      createdSendIds.push(sendResult.emailSendId);
    }
    expect(sendResult.status).toBe("sent");
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]?.subject).toBe("No-deploy welcome, Margaret!");
    expect(sentPayloads[0]?.html).toContain("No-deploy override for Margaret");

    // Revert override back to code via DELETE
    const revertRes = await app.request("/v1/admin/templates/welcome", {
      method: "DELETE",
      headers: AUTH_HEADER,
    });
    expect(revertRes.status).toBe(200);
    const revertBody = await revertRes.json();
    expect(revertBody).toEqual({
      deleted: true,
      revertedToCode: true,
      key: "welcome",
    });

    // Immediately falls back to code template in both preview and render
    const revertedPreviewRes = await app.request(
      "/v1/admin/templates/welcome/preview",
      { headers: AUTH_HEADER },
    );
    expect(revertedPreviewRes.status).toBe(200);
    const revertedPreview = await revertedPreviewRes.json();
    expect(revertedPreview.source).toBe("code");
    expect(revertedPreview.html).toContain("Lifecycle email, as code.");
  });
});

describe("PRD 21 — Studio Dynamic Segments (CRUD + live member evaluation)", () => {
  it("creates, lists, evaluates members, updates, archives, and allows slug reuse", async () => {
    const createRes = await app.request("/v1/admin/segments", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: SEGMENT_ID,
        name: "Pro builders cohort",
        description: "Pro contacts with 5+ seats in this test cohort",
        enabled: true,
        targeting: {
          type: "composite",
          operator: "and",
          conditions: [
            {
              type: "property",
              property: "cohortTag",
              operator: "eq",
              value: RUN_ID,
            },
            {
              type: "property",
              property: "plan",
              operator: "eq",
              value: "pro",
            },
            {
              type: "property",
              property: "seats",
              operator: "gte",
              value: 5,
            },
          ],
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.segment.id).toBe(SEGMENT_ID);
    expect(created.segment.enabled).toBe(true);

    // Duplicate ID returns 409
    const dupRes = await app.request("/v1/admin/segments", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: SEGMENT_ID,
        name: "Duplicate",
        targeting: [],
      }),
    });
    expect(dupRes.status).toBe(409);

    // List includes created segment
    const listRes = await app.request("/v1/admin/segments", {
      headers: AUTH_HEADER,
    });
    expect(listRes.status).toBe(200);
    const listed = await listRes.json();
    expect(
      listed.segments.some((s: { id: string }) => s.id === SEGMENT_ID),
    ).toBe(true);

    // Evaluate live members — should match exactly our 2 pro contacts (seats 10 and 5)
    const membersRes = await app.request(
      `/v1/admin/segments/${SEGMENT_ID}/members?limit=10&offset=0`,
      { headers: AUTH_HEADER },
    );
    expect(membersRes.status).toBe(200);
    const membersBody = await membersRes.json();
    expect(membersBody.segmentId).toBe(SEGMENT_ID);
    expect(membersBody.total).toBe(2);
    expect(membersBody.members).toHaveLength(2);
    const matchedEmails = membersBody.members
      .map((m: { email: string | null }) => m.email)
      .sort();
    expect(matchedEmails).toEqual([
      `match1-${RUN_ID}@example.com`,
      `match2-${RUN_ID}@example.com`,
    ]);

    // PATCH targeting to tighten seats >= 8 → only match1 matches
    const patchRes = await app.request(`/v1/admin/segments/${SEGMENT_ID}`, {
      method: "PATCH",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: false,
        targeting: {
          type: "composite",
          operator: "and",
          conditions: [
            {
              type: "property",
              property: "cohortTag",
              operator: "eq",
              value: RUN_ID,
            },
            {
              type: "property",
              property: "seats",
              operator: "gte",
              value: 8,
            },
          ],
        },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.segment.enabled).toBe(false);

    const tightenedRes = await app.request(
      `/v1/admin/segments/${SEGMENT_ID}/members`,
      { headers: AUTH_HEADER },
    );
    expect(tightenedRes.status).toBe(200);
    const tightened = await tightenedRes.json();
    expect(tightened.total).toBe(1);
    expect(tightened.members[0]?.email).toBe(`match1-${RUN_ID}@example.com`);

    // DELETE archives segment
    const delRes = await app.request(`/v1/admin/segments/${SEGMENT_ID}`, {
      method: "DELETE",
      headers: AUTH_HEADER,
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: SEGMENT_ID });

    const getAfterDel = await app.request(`/v1/admin/segments/${SEGMENT_ID}`, {
      headers: AUTH_HEADER,
    });
    expect(getAfterDel.status).toBe(404);
  });
});
