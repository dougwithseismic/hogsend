import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createInMemorySecondaryStorage, isRedisConfigured } from "./redis.js";

describe("optional Redis helpers & bounded in-memory storage", () => {
  const originalRedisUrl = process.env.REDIS_URL;

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = originalRedisUrl;
    }
  });

  it("detects whether REDIS_URL is explicitly configured", () => {
    delete process.env.REDIS_URL;
    assert.equal(isRedisConfigured(), false);

    process.env.REDIS_URL = "   ";
    assert.equal(isRedisConfigured(), false);

    process.env.REDIS_URL = "redis://localhost:6379";
    assert.equal(isRedisConfigured(), true);
  });

  it("stores, expires by TTL, deletes, and caps size in memory", async () => {
    const storage = createInMemorySecondaryStorage(2);
    await storage.set("a", "1", 60);
    await storage.set("b", "2");
    assert.equal(await storage.get("a"), "1");
    assert.equal(await storage.get("b"), "2");

    // Exceeding cap evicts oldest entry ("a")
    await storage.set("c", "3", 0.02);
    assert.equal(await storage.get("a"), null);
    assert.equal(await storage.get("b"), "2");
    assert.equal(await storage.get("c"), "3");

    // Waiting past short TTL expires "c" while keeping non-expiring "b"
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(await storage.get("c"), null);
    assert.equal(await storage.get("b"), "2");

    await storage.delete("b");
    assert.equal(await storage.get("b"), null);
  });
});
