// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHogsend } from "../client.js";
import {
  decorateCrossDomainUrl,
  isValidCrossDomainAnonId,
} from "../identity/cross-domain.js";
import { ANON_ID_KEY } from "../identity/identity-store.js";
import {
  createCookieStorage,
  createMemoryStorage,
  resolveStorage,
} from "../identity/storage.js";
import { bootSnippet, readScriptOptions } from "../snippet.js";

interface RecordedCall {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

function makeFetch() {
  const calls: RecordedCall[] = [];
  const fetchImpl = vi.fn(
    async (input: string | URL, init?: RequestInit): Promise<Response> => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body:
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : {},
      });
      return {
        ok: true,
        status: 202,
        headers: new Headers(),
        async text() {
          return JSON.stringify({ stored: true });
        },
      } as unknown as Response;
    },
  );
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

function lastEventBody(calls: RecordedCall[]): Record<string, unknown> {
  const events = calls.filter((c) => c.url.endsWith("/v1/events"));
  const last = events[events.length - 1];
  if (!last) throw new Error("no /v1/events POST recorded");
  return last.body;
}

/**
 * Install an in-memory cookie jar on `document.cookie` so tests can inspect
 * exact cookie attributes (`domain`, `max-age`, `SameSite`, `Secure`) AND
 * simulate cross-subdomain cookie sharing cleanly in happy-dom.
 */
function installMockCookieJar() {
  const writes: string[] = [];
  const jar = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(
    Document.prototype,
    "cookie",
  );

  Object.defineProperty(document, "cookie", {
    configurable: true,
    get() {
      return Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    set(raw: string) {
      writes.push(raw);
      const [pair = "", ...attrs] = raw.split(";");
      const eqIdx = pair.indexOf("=");
      if (eqIdx === -1) return;
      const key = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      const lowerAttrs = attrs.map((a) => a.trim().toLowerCase());
      if (lowerAttrs.includes("max-age=0")) {
        jar.delete(key);
      } else {
        jar.set(key, val);
      }
    },
  });

  return {
    writes,
    jar,
    restore() {
      if (descriptor) {
        Object.defineProperty(document, "cookie", descriptor);
      } else {
        delete (document as unknown as Record<string, unknown>).cookie;
      }
    },
  };
}

function setPageUrl(url: string) {
  (
    window as unknown as { happyDOM?: { setURL(u: string): void } }
  ).happyDOM?.setURL(url);
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  localStorage.clear();
  sessionStorage.clear();
  setPageUrl("https://marketing.acme.com/");
});

describe("createCookieStorage", () => {
  it("reads, writes, URL-encodes special values, and removes cookies", () => {
    const mock = installMockCookieJar();
    try {
      setPageUrl("https://app.acme.com/dashboard");
      const storage = createCookieStorage({ domain: ".acme.com" });

      expect(storage.get("hs_anon_id")).toBeNull();

      storage.set("hs_anon_id", "anon=1; special value/ü");
      expect(storage.get("hs_anon_id")).toBe("anon=1; special value/ü");

      const setWrite = mock.writes[0] ?? "";
      expect(setWrite).toContain(
        "hs_anon_id=anon%3D1%3B%20special%20value%2F%C3%BC",
      );
      expect(setWrite).toContain("path=/");
      expect(setWrite).toContain("max-age=31536000");
      expect(setWrite).toContain("SameSite=Lax");
      expect(setWrite).toContain("domain=.acme.com");
      expect(setWrite).toContain("Secure");

      storage.remove("hs_anon_id");
      expect(storage.get("hs_anon_id")).toBeNull();
      const removeWrite = mock.writes[1] ?? "";
      expect(removeWrite).toContain("max-age=0");
      expect(removeWrite).toContain("domain=.acme.com");
    } finally {
      mock.restore();
    }
  });

  it("auto-detects Secure from location.protocol and honors explicit options", () => {
    const mock = installMockCookieJar();
    try {
      setPageUrl("http://localhost:3000/");
      const httpStorage = createCookieStorage({
        maxAgeSeconds: 600,
        sameSite: "Strict",
      });
      httpStorage.set("k1", "v1");
      expect(mock.writes[0]).toContain("max-age=600");
      expect(mock.writes[0]).toContain("SameSite=Strict");
      expect(mock.writes[0]).not.toContain("Secure");

      const forcedSecure = createCookieStorage({
        sameSite: "None",
        secure: true,
      });
      forcedSecure.set("k2", "v2");
      expect(mock.writes[1]).toContain("SameSite=None");
      expect(mock.writes[1]).toContain("Secure");
    } finally {
      mock.restore();
    }
  });

  it("swallows document.cookie access errors without throwing", () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "cookie",
    );
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get() {
        return "";
      },
      set() {
        throw new Error("cookie blocked");
      },
    });
    try {
      const storage = createCookieStorage();
      expect(() => storage.set("a", "b")).not.toThrow();
      expect(() => storage.remove("a")).not.toThrow();
      expect(storage.get("a")).toBeNull();
    } finally {
      if (descriptor) {
        Object.defineProperty(document, "cookie", descriptor);
      }
    }
  });

  it("falls back to memory storage when document is unavailable (SSR)", () => {
    vi.stubGlobal("document", undefined);
    const storage = createCookieStorage({ domain: ".acme.com" });
    storage.set("hs_anon_id", "ssr-anon");
    expect(storage.get("hs_anon_id")).toBe("ssr-anon");
    storage.remove("hs_anon_id");
    expect(storage.get("hs_anon_id")).toBeNull();
  });
});

describe("cookieDomain subdomain sharing", () => {
  it("resolveStorage prefers explicit override over cookieDomain", () => {
    const custom = createMemoryStorage();
    expect(resolveStorage(custom, ".acme.com")).toBe(custom);
  });

  it("persists anon id into a shared subdomain cookie and reuses it across subdomains", () => {
    const mock = installMockCookieJar();
    try {
      setPageUrl("https://marketing.acme.com/");
      const { fetchImpl } = makeFetch();

      const siteA = createHogsend({
        apiUrl: "https://api.test.local",
        publishableKey: "pk_test",
        cookieDomain: ".acme.com",
        fetch: fetchImpl,
        flushOnUnload: false,
        captureRef: false,
        captureAttribution: false,
        realtime: "off",
      });

      const anonId = siteA.getDistinctId();
      expect(anonId).toBeTruthy();
      expect(mock.writes.some((w) => w.includes("domain=.acme.com"))).toBe(
        true,
      );
      expect(localStorage.getItem(ANON_ID_KEY)).toBeNull();

      // Simulate navigating to a sibling subdomain reading the same cookie jar
      setPageUrl("https://app.acme.com/welcome");
      const siteB = createHogsend({
        apiUrl: "https://api.test.local",
        publishableKey: "pk_test",
        cookieDomain: ".acme.com",
        fetch: fetchImpl,
        flushOnUnload: false,
        captureRef: false,
        captureAttribution: false,
        realtime: "off",
      });

      expect(siteB.getDistinctId()).toBe(anonId);
      siteA.teardown();
      siteB.teardown();
    } finally {
      mock.restore();
    }
  });
});

describe("decorateCrossDomainUrl", () => {
  it("appends hs_aid for exact and subdomain matches while preserving params and hash", () => {
    setPageUrl("https://marketing.example.com/pricing");
    const domains = ["app.example.com", "other.io"];

    expect(
      decorateCrossDomainUrl(
        "https://app.example.com/signup",
        "anon_123",
        domains,
      ),
    ).toBe("https://app.example.com/signup?hs_aid=anon_123");

    expect(
      decorateCrossDomainUrl(
        "https://shop.other.io/checkout?plan=pro&ref=nav#summary",
        "anon_123",
        domains,
      ),
    ).toBe(
      "https://shop.other.io/checkout?plan=pro&ref=nav&hs_aid=anon_123#summary",
    );

    // Leading dot in configured domain also works
    expect(
      decorateCrossDomainUrl("https://other.io/buy", "anon_123", [".other.io"]),
    ).toBe("https://other.io/buy?hs_aid=anon_123");
  });

  it("skips non-matching domains, suffix traps, same-host, existing hs_aid, and non-http(s)", () => {
    setPageUrl("https://marketing.example.com/pricing");
    const domains = ["example.com", "other.io"];

    // Non-matching domain
    expect(
      decorateCrossDomainUrl("https://google.com/search", "anon_123", domains),
    ).toBe("https://google.com/search");

    // Suffix trap must not match
    expect(
      decorateCrossDomainUrl("https://evilother.io/phish", "anon_123", domains),
    ).toBe("https://evilother.io/phish");

    // Same-host skipped even though example.com is in domains
    expect(
      decorateCrossDomainUrl(
        "https://marketing.example.com/about",
        "anon_123",
        domains,
      ),
    ).toBe("https://marketing.example.com/about");

    // Relative link is same-host → skipped
    expect(decorateCrossDomainUrl("/about", "anon_123", domains)).toBe(
      "/about",
    );

    // Already carries hs_aid → skipped
    expect(
      decorateCrossDomainUrl(
        "https://shop.other.io/?hs_aid=existing",
        "anon_123",
        domains,
      ),
    ).toBe("https://shop.other.io/?hs_aid=existing");

    // Non-http(s) links skipped
    expect(
      decorateCrossDomainUrl("mailto:hi@other.io", "anon_123", domains),
    ).toBe("mailto:hi@other.io");
    expect(
      decorateCrossDomainUrl("javascript:void(0)", "anon_123", domains),
    ).toBe("javascript:void(0)");
    expect(decorateCrossDomainUrl("tel:+15551234", "anon_123", domains)).toBe(
      "tel:+15551234",
    );
  });

  it("validates hs_aid format strictly", () => {
    expect(isValidCrossDomainAnonId("anon_123-abc.XYZ")).toBe(true);
    expect(isValidCrossDomainAnonId("")).toBe(false);
    expect(isValidCrossDomainAnonId("a".repeat(201))).toBe(false);
    expect(isValidCrossDomainAnonId("<script>alert(1)</script>")).toBe(false);
    expect(isValidCrossDomainAnonId("has space")).toBe(false);
  });
});

describe("cross-domain outbound click decoration & teardown", () => {
  it("decorates matching links on click and auxclick (including nested targets) and cleans up on teardown", () => {
    setPageUrl("https://sitea.com/blog");
    const { fetchImpl } = makeFetch();
    const storage = createMemoryStorage();
    storage.set(ANON_ID_KEY, "anon-site-a");

    const client = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      storage,
      crossDomain: ["siteb.com", "shop.sitec.io"],
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    document.body.innerHTML = `
      <a id="match" href="https://siteb.com/start?utm=1#hero"><span id="inner">Go</span></a>
      <a id="aux" href="https://shop.sitec.io/cart">Cart</a>
      <a id="other" href="https://unrelated.org/page">External</a>
      <a id="same" href="https://sitea.com/pricing">Same</a>
      <a id="after" href="https://siteb.com/after-teardown">After</a>
    `;

    // Prevent happy-dom navigation side effects while allowing capture phase to run
    document.addEventListener("click", (e) => e.preventDefault());

    // Click on nested span inside matching link
    const inner = document.getElementById("inner") as HTMLElement;
    inner.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(document.getElementById("match")?.getAttribute("href")).toBe(
      "https://siteb.com/start?utm=1&hs_aid=anon-site-a#hero",
    );

    // Middle-click (auxclick) on another matching link
    const aux = document.getElementById("aux") as HTMLAnchorElement;
    aux.dispatchEvent(
      new MouseEvent("auxclick", {
        bubbles: true,
        cancelable: true,
        button: 1,
      }),
    );
    expect(aux.getAttribute("href")).toBe(
      "https://shop.sitec.io/cart?hs_aid=anon-site-a",
    );

    // Non-matching & same-host links untouched
    const other = document.getElementById("other") as HTMLAnchorElement;
    other.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(other.getAttribute("href")).toBe("https://unrelated.org/page");

    const same = document.getElementById("same") as HTMLAnchorElement;
    same.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(same.getAttribute("href")).toBe("https://sitea.com/pricing");

    // Teardown detaches listeners
    client.teardown();
    const after = document.getElementById("after") as HTMLAnchorElement;
    after.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(after.getAttribute("href")).toBe("https://siteb.com/after-teardown");
  });
});

describe("cross-domain inbound hs_aid adoption", () => {
  it("adopts valid hs_aid for anonymous visitors, persists it, and strips it from the URL", async () => {
    setPageUrl(
      "https://siteb.com/landing?utm_source=blog&hs_aid=anon-from-a#top",
    );
    const replaceSpy = vi.spyOn(history, "replaceState");
    const { fetchImpl, calls } = makeFetch();
    const storage = createMemoryStorage();
    storage.set(ANON_ID_KEY, "old-local-anon");

    const client = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      storage,
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    expect(client.isIdentified()).toBe(false);
    expect(client.getDistinctId()).toBe("anon-from-a");
    expect(client.getSnapshot().identity.distinctId).toBe("anon-from-a");
    expect(storage.get(ANON_ID_KEY)).toBe("anon-from-a");

    expect(replaceSpy).toHaveBeenCalledOnce();
    expect(location.href).toBe("https://siteb.com/landing?utm_source=blog#top");

    await client.capture("page_seen");
    await client.flush();
    expect(lastEventBody(calls).anonymousId).toBe("anon-from-a");

    replaceSpy.mockRestore();
    client.teardown();
  });

  it("refuses to overwrite an already-identified user and still strips hs_aid", async () => {
    setPageUrl("https://siteb.com/app?hs_aid=anon-from-a");
    const { fetchImpl, calls } = makeFetch();
    const storage = createMemoryStorage();
    storage.set(ANON_ID_KEY, "existing-user-anon");

    const client = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      userId: "user_42",
      storage,
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    expect(client.isIdentified()).toBe(true);
    expect(client.getDistinctId()).toBe("user_42");
    expect(storage.get(ANON_ID_KEY)).toBe("existing-user-anon");
    expect(location.href).toBe("https://siteb.com/app");

    await client.capture("authed_action");
    await client.flush();
    const body = lastEventBody(calls);
    expect(body.userId).toBe("user_42");
    expect(body.anonymousId).toBe("existing-user-anon");

    client.teardown();
  });

  it("ignores malformed or oversized hs_aid values", () => {
    setPageUrl("https://siteb.com/?hs_aid=%3Cscript%3Ebad");
    const { fetchImpl } = makeFetch();
    const storage = createMemoryStorage();
    storage.set(ANON_ID_KEY, "safe-existing");

    const client = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      storage,
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    expect(client.getDistinctId()).toBe("safe-existing");
    expect(location.search).toBe("");
    client.teardown();
  });
});

describe("stream payload forwarding", () => {
  it("attaches stream to POST /v1/events when configured and omits when unset", async () => {
    const { fetchImpl, calls } = makeFetch();

    const tagged = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      stream: "marketing",
      storage: createMemoryStorage(),
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    await tagged.capture("cta_clicked", { label: "Start" });
    await tagged.flush();
    expect(lastEventBody(calls).stream).toBe("marketing");
    tagged.teardown();

    const untagged = createHogsend({
      apiUrl: "https://api.test.local",
      publishableKey: "pk_test",
      storage: createMemoryStorage(),
      fetch: fetchImpl,
      flushOnUnload: false,
      captureRef: false,
      captureAttribution: false,
      realtime: "off",
    });

    await untagged.capture("plain_event");
    await untagged.flush();
    expect(lastEventBody(calls).stream).toBeUndefined();
    untagged.teardown();
  });
});

describe("snippet data-* attributes for cross-site identity & stream", () => {
  function fakeScript(dataset: Record<string, string>, src?: string) {
    return { dataset, src: src ?? "" } as unknown as HTMLScriptElement;
  }

  it("parses data-stream, data-cookie-domain, data-cross-domain, and data-api-url", () => {
    const opts = readScriptOptions(
      fakeScript(
        {
          key: "pk_live",
          apiUrl: "https://ingest.acme.com",
          stream: "docs",
          cookieDomain: ".acme.com",
          crossDomain: "app.acme.com, shop.other.io , ",
        },
        "https://cdn.acme.com/hogsend.js",
      ),
    );

    expect(opts).toEqual({
      key: "pk_live",
      host: "https://ingest.acme.com",
      stream: "docs",
      cookieDomain: ".acme.com",
      crossDomain: ["app.acme.com", "shop.other.io"],
      pageview: false,
      dataLayerPush: false,
      connect: false,
    });
  });

  it("prefers data-host over data-api-url when both are set", () => {
    const opts = readScriptOptions(
      fakeScript({
        key: "pk_live",
        host: "https://host.acme.com",
        apiUrl: "https://api.acme.com",
      }),
    );
    expect(opts.host).toBe("https://host.acme.com");
  });

  it("forwards stream, cookieDomain, and crossDomain from bootSnippet into the client", async () => {
    const mock = installMockCookieJar();
    try {
      setPageUrl("https://docs.acme.com/guide");
      delete window.hogsend;
      const { fetchImpl, calls } = makeFetch();

      const client = bootSnippet({
        key: "pk_test",
        host: "https://api.test.local",
        stream: "docs",
        cookieDomain: ".acme.com",
        crossDomain: ["shop.other.io"],
        fetch: fetchImpl,
      });

      expect(client).not.toBeNull();
      expect(mock.writes.some((w) => w.includes("domain=.acme.com"))).toBe(
        true,
      );

      await client?.capture("doc_read");
      await client?.flush();
      expect(lastEventBody(calls).stream).toBe("docs");

      document.body.innerHTML =
        '<a id="out" href="https://shop.other.io/buy">Buy</a>';
      document.addEventListener("click", (e) => e.preventDefault());
      const out = document.getElementById("out") as HTMLAnchorElement;
      out.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      expect(out.getAttribute("href")).toBe(
        `https://shop.other.io/buy?hs_aid=${client?.getDistinctId()}`,
      );

      client?.teardown();
      delete window.hogsend;
    } finally {
      mock.restore();
    }
  });
});
