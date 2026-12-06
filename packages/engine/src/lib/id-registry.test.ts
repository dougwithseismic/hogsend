import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EmailProvider } from "@hogsend/core";
import { EVENTS_DEAL_PROVIDER } from "./crm-deals.js";
import { CrmProviderRegistry } from "./crm-provider-registry.js";
import { EmailProviderRegistry } from "./email-provider-registry.js";
import { IdRegistry } from "./id-registry.js";

describe("IdRegistry and provider registry specializations", () => {
  it("supports registration, lookup, last-writer-wins, ids(), has(), and count()", () => {
    const reg = new IdRegistry<{ id: string; label: string }>(
      (x) => x.id,
      [
        { id: "a", label: "first" },
        { id: "b", label: "second" },
      ],
    );

    assert.equal(reg.count(), 2);
    assert.equal(reg.has("a"), true);
    assert.equal(reg.has("missing"), false);
    assert.deepEqual(reg.ids(), ["a", "b"]);
    assert.equal(reg.get("a")?.label, "first");

    reg.register({ id: "a", label: "override" });
    assert.equal(reg.count(), 2);
    assert.equal(reg.get("a")?.label, "override");
    assert.deepEqual(
      reg.getAll().map((x) => x.label),
      ["override", "second"],
    );
  });

  it("EmailProviderRegistry defaults legacy pre-meta providers to resend", () => {
    const legacy = {} as EmailProvider;
    const reg = new EmailProviderRegistry([legacy]);
    assert.equal(reg.get("resend"), legacy);
    assert.equal(reg.count(), 1);
  });

  it("CrmProviderRegistry rejects the reserved events deal provider id", () => {
    assert.throws(
      () =>
        new CrmProviderRegistry([
          { meta: { id: EVENTS_DEAL_PROVIDER, name: "Events" } } as never,
        ]),
      /reserved/,
    );
  });
});
