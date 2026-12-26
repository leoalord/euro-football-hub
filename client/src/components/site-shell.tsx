import type { ReactNode } from "react";
import { Link } from "wouter";

/** Header and footer shared by every page. */
export function SiteHeader({ active, status, children }: { active?: "leagues" | "cups"; status?: string; children?: ReactNode }) {
  const tab = (name: "leagues" | "cups", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === name ? "page" : undefined}
      className={`px-3 py-1.5 rounded-md transition-colors ${active === name ? "bg-accent text-foreground font-medium" : "text-muted-foreground hover:text-foreground"}`}
    >
      {label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-50 bg-background border-b border-border">
      <div className={`max-w-7xl mx-auto px-4 pt-3 flex items-center gap-4 sm:gap-6 ${children ? "" : "pb-3"}`}>
        <Link href="/" className="flex items-center gap-2.5 whitespace-nowrap">
          <svg viewBox="0 0 32 32" className="w-8 h-8 flex-shrink-0 text-primary" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <circle cx="16" cy="16" r="14" stroke="currentColor" strokeWidth="2" />
            <path d="M16 4 L16 28 M4 16 L28 16" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
            <circle cx="16" cy="16" r="6" stroke="currentColor" strokeWidth="2" />
            <circle cx="16" cy="16" r="1.5" fill="currentColor" />
          </svg>
          <span className="font-display text-xl sm:text-2xl font-semibold leading-none text-foreground">Euro Football Hub</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm sm:text-[15px] ml-auto sm:ml-0" aria-label="Main">
          {tab("leagues", "/", "Leagues")}
          {tab("cups", "/cups", "Cups")}
        </nav>
        {status && <p className="hidden md:block ml-auto text-[13px] text-muted-foreground">{status}</p>}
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
