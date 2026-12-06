import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  cn,
  dataVariants,
  HogsendContext,
  type HogsendContextValue,
  resolveSystemColorMode,
  useFlag,
  useFlags,
  useGroup,
  useHogsend,
  VisuallyHidden,
} from "../index.js";

function createFakeClient(initial: {
  flags?: Record<string, unknown>;
  groups?: Record<string, string>;
}) {
  const listeners = new Set<() => void>();
  let state = {
    flags: initial.flags ?? {},
    groups: initial.groups ?? {},
    contact: { traits: {}, status: "idle" as const },
    identity: { distinctId: "u1", isIdentified: true },
    preferences: { status: "idle" as const, unsubscribedAll: false, lists: [] },
    feed: {
      items: [],
      unreadCount: 0,
      unseenCount: 0,
      hasMore: false,
      status: "idle" as const,
    },
    banners: [],
    toasts: [],
  };

  return {
    store: {
      getSnapshot: () => state,
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      setState: (next: typeof state) => {
        state = next;
        for (const fn of listeners) fn();
      },
    },
    capture: () => {},
    identify: () => {},
    reset: () => {},
    group: () => {},
    resetGroups: () => {},
  };
}

describe("@hogsend/react utilities & hooks", () => {
  it("merges classes with cn and emits data attributes with dataVariants", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
    expect(
      dataVariants({
        size: "sm",
        active: true,
        disabled: false,
        extra: undefined,
      }),
    ).toEqual({
      "data-size": "sm",
      "data-active": "",
    });
    expect(resolveSystemColorMode()).toBe("light");
  });

  it("renders VisuallyHidden cleanly on the server", () => {
    const html = renderToStaticMarkup(
      createElement(VisuallyHidden, null, "Screen reader label"),
    );
    expect(html).toContain("Screen reader label");
    expect(html).toContain("position:absolute");
    expect(html).toContain("clip:rect(0, 0, 0, 0)");
  });

  it("throws clear errors when hooks are used outside <HogsendProvider>", () => {
    function OrphanFlag() {
      useFlag("beta");
      return null;
    }
    function OrphanClient() {
      useHogsend();
      return null;
    }
    expect(() => renderToStaticMarkup(createElement(OrphanFlag))).toThrow(
      /HogsendProvider/,
    );
    expect(() => renderToStaticMarkup(createElement(OrphanClient))).toThrow(
      /HogsendProvider/,
    );
  });

  it("reads evaluated flags and groups reactively inside HogsendContext", () => {
    const client = createFakeClient({
      flags: { "ai-pr-summary-v2": true, "banner-copy": "usage" },
      groups: { company: "linearforge.dev" },
    });

    const ctxValue = {
      client,
      colorMode: {
        mode: "dark",
        resolved: "dark",
        setMode: () => {},
      },
    } as unknown as HogsendContextValue;

    function Reader() {
      const enabled = useFlag("ai-pr-summary-v2");
      const all = useFlags();
      const { groups } = useGroup();
      return createElement(
        "div",
        null,
        `flag:${String(enabled)}|count:${Object.keys(all).length}|company:${groups.company}`,
      );
    }

    const html = renderToStaticMarkup(
      createElement(
        HogsendContext.Provider,
        { value: ctxValue },
        createElement(Reader),
      ),
    );
    expect(html).toContain("flag:true|count:2|company:linearforge.dev");
  });
});
