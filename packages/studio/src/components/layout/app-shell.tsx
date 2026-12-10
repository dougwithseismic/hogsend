import { Outlet } from "@tanstack/react-router";
import { LogOut, Menu, Sparkles, X, Zap } from "lucide-react";
import { useCallback, useState } from "react";
import { AgentChatContext } from "@/components/agent/agent-context";
import { AgentPanel } from "@/components/agent/agent-panel";
import { DebugDrawer, FireEventContext } from "@/components/debug/debug-drawer";
import {
  StreamProvider,
  useStreamScope,
} from "@/components/streams/stream-context";
import { Button } from "@/components/ui/button";
import { signOut, useSession } from "@/lib/auth-client";
import { config } from "@/lib/config";
import { Sidebar } from "./sidebar";

function AuthHeaderControls() {
  const { data: session } = useSession();
  return (
    <>
      {session?.user ? (
        <span className="hidden text-sm text-white/50 sm:inline">
          {session.user.email}
        </span>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          void signOut();
        }}
      >
        <LogOut strokeWidth={1.5} className="h-4 w-4" />
        <span className="hidden sm:inline">Sign out</span>
      </Button>
    </>
  );
}

function ActiveStreamChip() {
  const { selectedStream, setSelectedStreamId } = useStreamScope();
  if (!selectedStream) return null;
  return (
    <div className="mr-auto flex items-center gap-2 rounded-full border border-hairline-faint bg-white/[0.04] py-1 pl-2.5 pr-1.5 text-xs text-white/85">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: selectedStream.color }}
      />
      <span className="max-w-[180px] truncate font-medium">
        {selectedStream.name}
      </span>
      <button
        type="button"
        onClick={() => setSelectedStreamId(null)}
        className="rounded-full p-0.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white"
        title="Return to All streams"
        aria-label="Clear stream filter"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

export function AppShell() {
  // Debug is a global drawer (not a page) so a test event can be fired from
  // anywhere without leaving the current view. The opener is shared via context
  // so descendant views (e.g. the Overview CTA) can trigger it too.
  const [debugOpen, setDebugOpen] = useState(false);
  const fireEvent = useCallback(() => setDebugOpen(true), []);
  const [agentOpen, setAgentOpen] = useState(false);
  const openAgent = useCallback(() => setAgentOpen(true), []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <StreamProvider>
      <div className="flex h-full min-w-0 bg-ink text-white">
        <Sidebar
          mobileOpen={mobileNavOpen}
          onMobileClose={() => setMobileNavOpen(false)}
        />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {config.isDemo ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f64838]/30 bg-[#f64838]/10 px-4 py-2 text-xs text-white/85 sm:px-6">
              <span>
                <strong className="font-semibold text-white">
                  Interactive Demo · Forgeline
                </strong>{" "}
                — running the real{" "}
                <code className="font-mono">@hogsend/studio</code> SPA against
                an in-browser dataset ($0 backend). Switch streams, toggle
                journeys, inspect causal lift, or fire test events freely.
              </span>
              <a
                href="https://hogsend.com/docs/getting-started"
                className="font-medium text-white underline underline-offset-4 hover:text-white/80"
              >
                Self-host or run pnpm simulate →
              </a>
            </div>
          ) : null}
          <header className="flex h-14 shrink-0 items-center justify-end gap-2 border-b border-hairline-faint bg-ink/30 px-4 backdrop-blur-[7px] sm:gap-3 sm:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="mr-auto md:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <ActiveStreamChip />
            {!config.isDemo ? (
              <Button variant="outline" size="sm" onClick={openAgent}>
                <Sparkles strokeWidth={1.5} className="h-4 w-4" />
                Agent
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={fireEvent}>
              <Zap strokeWidth={1.5} className="h-4 w-4" />
              Fire event
            </Button>
            {config.isDemo ? (
              <span className="hidden text-sm text-white/50 sm:inline">
                demo@forgeline.dev
              </span>
            ) : (
              <AuthHeaderControls />
            )}
          </header>
          <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
            <AgentChatContext.Provider value={openAgent}>
              <FireEventContext.Provider value={fireEvent}>
                <Outlet />
              </FireEventContext.Provider>
            </AgentChatContext.Provider>
          </main>
        </div>
        <DebugDrawer open={debugOpen} onClose={() => setDebugOpen(false)} />
        <AgentPanel open={agentOpen} onClose={() => setAgentOpen(false)} />
      </div>
    </StreamProvider>
  );
}
