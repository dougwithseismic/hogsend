/**
 * Opt-in cross-domain link decoration and inbound anonymous-id adoption for
 * sibling root domains (`siteA.com` → `siteB.com`).
 *
 * Outbound: a lightweight delegated `click` + `auxclick` listener appends
 * `?hs_aid=<anonId>` to links whose hostname matches the configured
 * `crossDomain` allowlist (exact or `.entry` subdomain) and differs from the
 * current host.
 *
 * Inbound: on client init, a valid `hs_aid` query parameter is adopted as the
 * stored anonymous id ONLY IF the session is not already identified, then
 * stripped from the address bar via `history.replaceState`.
 */

import type { IdentityStore } from "./identity-store.js";

/** Query parameter used to hand off the anonymous id across root domains. */
export const CROSS_DOMAIN_PARAM = "hs_aid";

const SAFE_ANON_ID_RE = /^[A-Za-z0-9_.-]+$/;
const MAX_ANON_ID_LENGTH = 200;

/**
 * Validate an anonymous id for safe cross-domain handoff: non-empty string,
 * max 200 characters, restricted to `[A-Za-z0-9_.-]`.
 */
export function isValidCrossDomainAnonId(
  value: string | null | undefined,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ANON_ID_LENGTH &&
    SAFE_ANON_ID_RE.test(value)
  );
}

function matchesDomain(hostname: string, domains: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  for (const entry of domains) {
    const normalized = entry.trim().toLowerCase().replace(/^\.+/, "");
    if (!normalized) continue;
    if (host === normalized || host.endsWith(`.${normalized}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Decorate an outbound URL with `?hs_aid=<anonId>` when it targets a matching
 * cross-domain host (exact match or `.entry` subdomain) that differs from the
 * current hostname. Preserves existing query params and hash fragments; skips
 * non-http(s) URLs, same-host links, invalid ids, and URLs that already carry
 * `hs_aid`.
 */
export function decorateCrossDomainUrl(
  url: string,
  anonId: string,
  domains: readonly string[],
  currentHostname?: string,
): string {
  if (!url || !isValidCrossDomainAnonId(anonId) || domains.length === 0) {
    return url;
  }

  let parsed: URL;
  try {
    const base =
      typeof location !== "undefined" && location.href
        ? location.href
        : undefined;
    parsed = new URL(url, base);
  } catch {
    return url;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return url;
  }

  if (parsed.searchParams.has(CROSS_DOMAIN_PARAM)) {
    return url;
  }

  const targetHost = parsed.hostname.toLowerCase();
  const activeHost = (
    currentHostname ??
    (typeof location !== "undefined" ? location.hostname : "")
  ).toLowerCase();

  if (activeHost && targetHost === activeHost) {
    return url;
  }

  if (!matchesDomain(targetHost, domains)) {
    return url;
  }

  parsed.searchParams.set(CROSS_DOMAIN_PARAM, anonId);
  return parsed.toString();
}

export interface CrossDomainLinkerOptions {
  domains: readonly string[];
  getAnonId: () => string;
}

/**
 * Attach a delegated `click` and `auxclick` listener on `document` that
 * decorates outbound `<a href>` elements matching `domains`. Returns a cleanup
 * function that detaches both listeners. SSR-safe (no-op without DOM).
 */
export function installCrossDomainLinker(
  opts: CrossDomainLinkerOptions,
): () => void {
  if (
    opts.domains.length === 0 ||
    typeof document === "undefined" ||
    typeof document.addEventListener !== "function"
  ) {
    return () => {};
  }

  const onLinkActivate = (event: Event): void => {
    const target = event.target;
    if (!target || typeof (target as Element).closest !== "function") return;
    const anchor = (target as Element).closest(
      "a[href]",
    ) as HTMLAnchorElement | null;
    if (!anchor) return;

    const rawHref = anchor.getAttribute("href");
    if (!rawHref) return;

    const decorated = decorateCrossDomainUrl(
      rawHref,
      opts.getAnonId(),
      opts.domains,
    );
    if (decorated !== rawHref) {
      anchor.setAttribute("href", decorated);
    }
  };

  document.addEventListener("click", onLinkActivate, true);
  document.addEventListener("auxclick", onLinkActivate, true);

  return () => {
    document.removeEventListener("click", onLinkActivate, true);
    document.removeEventListener("auxclick", onLinkActivate, true);
  };
}

/** Read the inbound `hs_aid` query parameter from `location`. SSR-safe. */
export function readCrossDomainAnonId(): string | null {
  if (typeof location === "undefined") return null;
  try {
    if (location.href) {
      return new URL(location.href).searchParams.get(CROSS_DOMAIN_PARAM);
    }
    if (location.search) {
      return new URLSearchParams(location.search).get(CROSS_DOMAIN_PARAM);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strip `hs_aid` from the current URL via `history.replaceState` without
 * navigating or adding a history entry (mirrors `hs_ref` stripping).
 */
export function stripCrossDomainParam(): void {
  if (typeof location === "undefined" || typeof history === "undefined") {
    return;
  }
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has(CROSS_DOMAIN_PARAM)) return;
    url.searchParams.delete(CROSS_DOMAIN_PARAM);
    history.replaceState(history.state, "", url.toString());
  } catch {
    // Unparseable URL or restricted history — leave it; the param is inert.
  }
}

/**
 * On client init, check `location.search` for `hs_aid`. When valid and the
 * current session is NOT already identified, adopt it as the stored anonymous
 * id. Always strips `hs_aid` from the address bar when present.
 */
export function adoptCrossDomainIdentity(
  identity: IdentityStore,
): string | null {
  const raw = readCrossDomainAnonId();
  if (raw === null) return null;

  let adopted: string | null = null;
  if (isValidCrossDomainAnonId(raw) && !identity.isIdentified()) {
    identity.setAnonymousId(raw);
    adopted = raw;
  }

  stripCrossDomainParam();
  return adopted;
}
