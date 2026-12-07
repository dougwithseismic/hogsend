import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, Layers, Plus } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  listStreams,
  qk,
  type StreamBadge,
  type StreamItem,
} from "@/lib/admin-api";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "hogsend-studio:active-stream";

type StreamContextValue = {
  streams: StreamItem[];
  isLoading: boolean;
  /** `null` means "All Streams" (portfolio view). */
  selectedStreamId: string | null;
  selectedStream: StreamItem | null;
  setSelectedStreamId: (id: string | null) => void;
};

const StreamContext = createContext<StreamContextValue | null>(null);

function readStoredStreamId(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw?.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredStreamId(id: string | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Best-effort persistence.
  }
}

export function StreamProvider({ children }: { children: ReactNode }) {
  const [selectedStreamId, setSelectedState] = useState<string | null>(() =>
    readStoredStreamId(),
  );

  const streamsQuery = useQuery({
    queryKey: qk.streams,
    queryFn: () => listStreams(false),
    staleTime: 30_000,
  });

  const streams = streamsQuery.data?.streams ?? [];

  const setSelectedStreamId = useCallback((id: string | null) => {
    setSelectedState(id);
    writeStoredStreamId(id);
  }, []);

  // If a previously selected stream was archived or belongs to another env,
  // reset gracefully back to All Streams once the list loads.
  useEffect(() => {
    if (!streamsQuery.isSuccess || !selectedStreamId) return;
    if (!streams.some((s) => s.id === selectedStreamId)) {
      setSelectedStreamId(null);
    }
  }, [streamsQuery.isSuccess, selectedStreamId, streams, setSelectedStreamId]);

  const selectedStream = useMemo(
    () => streams.find((s) => s.id === selectedStreamId) ?? null,
    [streams, selectedStreamId],
  );

  const value = useMemo<StreamContextValue>(
    () => ({
      streams,
      isLoading: streamsQuery.isPending,
      selectedStreamId: selectedStream ? selectedStream.id : null,
      selectedStream,
      setSelectedStreamId,
    }),
    [streams, streamsQuery.isPending, selectedStream, setSelectedStreamId],
  );

  return (
    <StreamContext.Provider value={value}>{children}</StreamContext.Provider>
  );
}

export function useStreamScope(): StreamContextValue {
  const ctx = useContext(StreamContext);
  if (!ctx) {
    throw new Error("useStreamScope must be used inside <StreamProvider>");
  }
  return ctx;
}

/** Compact colour-dot badge showing which app/stream an event or profile belongs to. */
export function StreamBadgePill({
  stream,
  onClick,
  className,
}: {
  stream: StreamBadge;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}) {
  const inner = (
    <>
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: stream.color }}
        aria-hidden="true"
      />
      <span className="truncate">{stream.name}</span>
    </>
  );

  const base = cn(
    "inline-flex max-w-[160px] items-center gap-1.5 rounded-full border border-hairline-faint bg-white/[0.04] px-2 py-0.5 text-xs font-medium text-white/85",
    onClick ? "transition-colors hover:border-white/25 hover:bg-white/10" : "",
    className,
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={base}>
        {inner}
      </button>
    );
  }
  return <span className={base}>{inner}</span>;
}

/** Sidebar global Stream Switcher: All Streams (Portfolio) or a single app. */
export function StreamSwitcher() {
  const { streams, selectedStream, selectedStreamId, setSelectedStreamId } =
    useStreamScope();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        rootRef.current &&
        e.target instanceof globalThis.Node &&
        !rootRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative border-b border-hairline-faint p-2">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select active stream"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-md border border-hairline-faint bg-white/[0.03] px-2.5 py-2 text-left text-sm text-white transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {selectedStream ? (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: selectedStream.color }}
          />
        ) : (
          <Layers className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.5} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium leading-tight">
            {selectedStream ? selectedStream.name : "All streams"}
          </span>
          <span className="block truncate text-[11px] text-white/45">
            {selectedStream
              ? selectedStream.slug
              : `${streams.length} ${streams.length === 1 ? "app" : "apps"} connected`}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-white/40 transition-transform",
            open ? "rotate-180" : "",
          )}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-2 right-2 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-hairline-faint bg-raised py-1 shadow-xl"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedStreamId === null}
            onClick={() => {
              setSelectedStreamId(null);
              setOpen(false);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-white/85 transition-colors hover:bg-white/5"
          >
            <Layers className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate">All streams</span>
            {selectedStreamId === null ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
            ) : null}
          </button>

          {streams.length > 0 ? (
            <div className="my-1 border-t border-hairline-faint" />
          ) : null}

          {streams.map((s) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={selectedStreamId === s.id}
              onClick={() => {
                setSelectedStreamId(s.id);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-white/85 transition-colors hover:bg-white/5"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{s.name}</span>
                <span className="block truncate font-mono text-[11px] text-white/40">
                  {s.slug}
                </span>
              </span>
              {selectedStreamId === s.id ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
              ) : null}
            </button>
          ))}

          <div className="mt-1 border-t border-hairline-faint pt-1">
            <Link
              to="/streams"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Manage streams
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
