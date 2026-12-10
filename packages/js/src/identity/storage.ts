/**
 * Storage adapters for the identity store. Defaults to `localStorage` when
 * available, falls back to an in-memory adapter (SSR, private mode, native
 * runtimes). All access is guarded so the SSR/memory path never throws.
 */

import type { StorageAdapter } from "../types.js";

/** An in-memory storage adapter (SSR-safe fallback). */
export function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

/** True when a usable `localStorage` is present in this runtime. */
function hasLocalStorage(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    const probe = "__hs_probe__";
    localStorage.setItem(probe, probe);
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * A `localStorage`-backed adapter that swallows quota/security errors so a
 * single failing write never breaks identity. Falls through to memory when
 * `localStorage` is unavailable at construction.
 */
export function createLocalStorage(): StorageAdapter {
  if (!hasLocalStorage()) return createMemoryStorage();
  return {
    get: (key) => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        // ignore quota/security failures
      }
    },
    remove: (key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

const DEFAULT_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** Options for {@link createCookieStorage}. */
export interface CookieStorageOptions {
  /** Cookie domain attribute (e.g. `".acme.com"` for subdomain sharing). */
  domain?: string;
  /** Cookie lifetime in seconds. Defaults to 365 days (`31536000`). */
  maxAgeSeconds?: number;
  /** SameSite policy. Defaults to `"Lax"`. */
  sameSite?: "Lax" | "Strict" | "None";
  /**
   * Whether to attach the `Secure` flag. Defaults to `true` when
   * `location.protocol === "https:"`, otherwise `false`.
   */
  secure?: boolean;
}

/** True when `document.cookie` is accessible in this runtime. */
function hasCookieStorage(): boolean {
  try {
    return (
      typeof document !== "undefined" && typeof document.cookie === "string"
    );
  } catch {
    return false;
  }
}

/**
 * A first-party cookie-backed adapter for seamless cross-subdomain identity
 * sharing (`*.yourdomain.com`). URL-encodes values, swallows all errors, and
 * falls back to {@link createMemoryStorage} in SSR / non-DOM environments.
 */
export function createCookieStorage(
  opts?: CookieStorageOptions,
): StorageAdapter {
  if (!hasCookieStorage()) return createMemoryStorage();

  const domain = opts?.domain?.trim();
  const maxAgeSeconds = opts?.maxAgeSeconds ?? DEFAULT_COOKIE_MAX_AGE_SECONDS;
  const sameSite = opts?.sameSite ?? "Lax";

  function isSecure(): boolean {
    if (opts?.secure !== undefined) return opts.secure;
    try {
      return typeof location !== "undefined" && location.protocol === "https:";
    } catch {
      return false;
    }
  }

  function formatAttributes(maxAge: number, expired = false): string {
    const parts = [
      "path=/",
      `max-age=${maxAge}`,
      ...(expired ? ["expires=Thu, 01 Jan 1970 00:00:00 GMT"] : []),
      `SameSite=${sameSite}`,
    ];
    if (domain) parts.push(`domain=${domain}`);
    if (isSecure()) parts.push("Secure");
    return parts.join("; ");
  }

  return {
    get: (key) => {
      try {
        const raw = document.cookie;
        if (!raw) return null;
        const prefix = `${encodeURIComponent(key)}=`;
        for (const entry of raw.split(";")) {
          const trimmed = entry.trim();
          if (trimmed.startsWith(prefix)) {
            const val = trimmed.slice(prefix.length);
            try {
              return decodeURIComponent(val);
            } catch {
              return val;
            }
          }
        }
        return null;
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        // biome-ignore lint/suspicious/noDocumentCookie: synchronous StorageAdapter requires document.cookie for cross-browser first-party storage
        document.cookie = `${encodeURIComponent(key)}=${encodeURIComponent(value)}; ${formatAttributes(maxAgeSeconds)}`;
      } catch {
        // ignore cookie write failures
      }
    },
    remove: (key) => {
      try {
        // biome-ignore lint/suspicious/noDocumentCookie: synchronous StorageAdapter requires document.cookie for cross-browser first-party storage
        document.cookie = `${encodeURIComponent(key)}=; ${formatAttributes(0, true)}`;
      } catch {
        // ignore
      }
    },
  };
}

/**
 * Resolve the effective storage adapter: explicit override > first-party
 * cookie storage (when `cookieDomain` is configured) > `localStorage` with
 * memory fallback.
 */
export function resolveStorage(
  override?: StorageAdapter,
  cookieDomain?: string,
): StorageAdapter {
  if (override) return override;
  if (cookieDomain) return createCookieStorage({ domain: cookieDomain });
  return createLocalStorage();
}

/**
 * Generate a UUID v4, preferring `crypto.randomUUID`. Guarded for non-secure
 * contexts (no `crypto`): falls back to a Math.random-based v4 so the
 * SSR/memory path never throws. The fallback is NOT cryptographically strong —
 * it only seeds an anon id, never a security token.
 */
export function generateId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = (Math.random() * 16) | 0;
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}
