import { describe, expect, it, vi } from "vitest";
import { Hogsend, HogsendAPIError, RateLimitError } from "../index.js";

describe("@hogsend/client error hierarchy & retry/error handling", () => {
  it("preserves prototype chain for HogsendAPIError and RateLimitError", () => {
    const apiErr = new HogsendAPIError("Not found", 404, { code: "NOT_FOUND" });
    expect(apiErr).toBeInstanceOf(Error);
    expect(apiErr).toBeInstanceOf(HogsendAPIError);
    expect(apiErr).not.toBeInstanceOf(RateLimitError);
    expect(apiErr.name).toBe("HogsendAPIError");
    expect(apiErr.status).toBe(404);
    expect(apiErr.body).toEqual({ code: "NOT_FOUND" });

    const rlErr = new RateLimitError("Too many requests", { limit: 100 }, 42);
    expect(rlErr).toBeInstanceOf(Error);
    expect(rlErr).toBeInstanceOf(HogsendAPIError);
    expect(rlErr).toBeInstanceOf(RateLimitError);
    expect(rlErr.name).toBe("RateLimitError");
    expect(rlErr.status).toBe(429);
    expect(rlErr.retryAfter).toBe(42);
  });

  it("throws RateLimitError with parsed Retry-After on HTTP 429", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "Rate limit exceeded" }), {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": "15",
        },
      }),
    );

    const client = new Hogsend({
      apiKey: "hsk_test_123",
      baseUrl: "https://api.example.com",
      fetch: fetchMock,
    });

    await expect(
      client.events.send({ name: "user.created", userId: "u1" }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(RateLimitError);
      const rl = err as RateLimitError;
      expect(rl.status).toBe(429);
      expect(rl.retryAfter).toBe(15);
      return true;
    });
  });

  it("wraps transport failures in HogsendAPIError with status 0", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("ECONNREFUSED"));

    const client = new Hogsend({
      apiKey: "hsk_test_123",
      baseUrl: "https://api.example.com",
      fetch: fetchMock,
    });

    await expect(
      client.events.send({ name: "user.created", userId: "u1" }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HogsendAPIError);
      expect((err as HogsendAPIError).status).toBe(0);
      return true;
    });
  });
});
