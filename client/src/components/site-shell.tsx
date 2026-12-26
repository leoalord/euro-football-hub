import type { ReactNode } from "react";
import { Link } from "wouter";

import { Clock3, ListOrdered, Moon, Sun, Trophy } from "lucide-react";
import { useTheme } from "next-themes";

/** Header and footer shared by every page. */
export function SiteHeader({ active, status, children }: { active?: "leagues" | "cups"; status?: string; children?: ReactNode }) {
  const { theme, setTheme } = useTheme();
  const dark = theme === "dark";
  const tab = (name: "leagues" | "cups", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === name ? "page" : undefined}
      className="main-link"
    >
      {name === "leagues" ? <ListOrdered /> : <Trophy />}
      {label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-50 bg-card shadow-sm">
      <div className="masthead">
        <div className="max-w-7xl mx-auto px-4 flex items-center">
          <Link href="/" className="wordmark font-display" aria-label="Euro Football Hub">
            <img src="/favicon.svg" width="34" height="34" alt="" />
            <span>Euro Football <b>Hub</b></span>
          </Link>
          <nav className="flex self-stretch ml-auto sm:ml-10" aria-label="Main">
            {tab("leagues", "/", "Leagues")}
            {tab("cups", "/cups", "Cups")}
          </nav>
          {status && <p className="hidden md:flex items-center gap-2 ml-auto text-xs text-slate-300"><Clock3 size={14} />{status}</p>}
          <button type="button" className={`theme-switch ${status ? "sm:ml-auto md:ml-5" : "sm:ml-auto"}`}
            onClick={() => setTheme(dark ? "light" : "dark")}
            aria-label={dark ? "Use light mode" : "Use dark mode"}>
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </div>
      {children}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border mt-8 py-6">
      <div className="max-w-7xl mx-auto px-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted-foreground">
        <p>
          Data from ESPN and DraftKings. Prediction markets from{" "}
          <a href="https://kalshi.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">Kalshi</a>.
          News from ESPN and BBC Sport.
        </p>
        <Link href="/privacy" className="underline hover:text-foreground">Privacy</Link>
      </div>
    </footer>
  );
}
