import { Outlet } from "@tanstack/react-router";
import { LogOut, Sparkles, Zap } from "lucide-react";
import { useCallback, useState } from "react";
import { AgentChatContext } from "@/components/agent/agent-context";
import { AgentPanel } from "@/components/agent/agent-panel";
import { DebugDrawer, FireEventContext } from "@/components/debug/debug-drawer";
import { Button } from "@/components/ui/button";
import { signOut, useSession } from "@/lib/auth-client";
import { config } from "@/lib/config";
import { Sidebar } from "./sidebar";

function AuthHeaderControls() {
  const { data: session } = useSession();
  return (
    <>
      {session?.user ? (
        <span className="text-sm text-white/50">{session.user.email}</span>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          void signOut();
        }}
      >
        <LogOut strokeWidth={1.5} className="h-4 w-4" />
        Sign out
      </Button>
    </>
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

  return (
    <div className="flex h-full bg-ink text-white">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        {config.isDemo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f64838]/30 bg-[#f64838]/10 px-6 py-2 text-xs text-white/85">
            <span>
              <strong className="font-semibold text-white">
                Interactive Demo · Forgeline
              </strong>{" "}
              — running the real{" "}
              <code className="font-mono">@hogsend/studio</code> SPA against an
              in-browser dataset ($0 backend). Toggle journeys, inspect causal
              lift, or fire test events freely.
            </span>
            <a
              href="https://hogsend.com/docs/getting-started"
              className="font-medium text-white underline underline-offset-4 hover:text-white/80"
            >
              Self-host or run pnpm simulate →
            </a>
          </div>
        ) : null}
        <header className="flex h-14 items-center justify-end gap-3 border-b border-hairline-faint bg-ink/30 px-6 backdrop-blur-[7px]">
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
            <span className="text-sm text-white/50">demo@forgeline.dev</span>
          ) : (
            <AuthHeaderControls />
          )}
        </header>
        <main className="flex-1 overflow-y-auto p-6">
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
  );
}
