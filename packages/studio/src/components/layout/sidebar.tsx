import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, BookOpen, X } from "lucide-react";
import { StreamSwitcher } from "@/components/streams/stream-context";
import { links } from "@/lib/links";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { navItems } from "./nav";

export function Sidebar({
  mobileOpen = false,
  onMobileClose,
}: {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  const pathname = useRouterState({
    select: (s) => s.location.pathname,
  });

  const content = (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-hairline-faint bg-ink">
      <div className="flex h-14 items-center justify-between border-b border-hairline-faint px-5">
        <Logo />
        {onMobileClose ? (
          <button
            type="button"
            onClick={onMobileClose}
            aria-label="Close navigation menu"
            className="rounded-md p-1.5 text-white/60 hover:bg-white/5 hover:text-white md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <StreamSwitcher />
      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {navItems.map((item) => {
          const active =
            item.path === "/"
              ? pathname === "/"
              : pathname.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onMobileClose}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-[15px] tracking-[-0.02em] outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-accent",
                active
                  ? "bg-accent-tint text-accent"
                  : "text-white/60 hover:bg-white/5 hover:text-white",
              )}
            >
              <Icon strokeWidth={1.5} className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-hairline-faint p-2">
        <a
          href={links.docs}
          target="_blank"
          rel="noreferrer"
          className="group flex items-center gap-3 rounded-md px-3 py-2 text-[15px] tracking-[-0.02em] text-white/60 outline-none transition-colors duration-200 hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-accent"
        >
          <BookOpen strokeWidth={1.5} className="h-4 w-4" />
          Docs
          <ArrowUpRight className="ml-auto h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-full md:flex">{content}</div>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
            onClick={onMobileClose}
          />
          <div className="relative z-10 flex h-full">{content}</div>
        </div>
      ) : null}
    </>
  );
}
