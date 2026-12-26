import { scheduleFixtureChecks } from "@shared/fixture-refresh";
import { leagueFixtures } from "@shared/fixture-status";
import { useFixtureClock } from "@/hooks/use-fixture-clock";
import { CompetitionBanner } from "@/components/competition-banner";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { leagueSlugs, type DashboardData, type LeagueData, type SiteUpdates } from "@shared/schema";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import NotFound from "@/pages/not-found";
import { LeaguePanel } from "@/components/league-panel";
import { Maximize2, Minimize2 } from "lucide-react";
import { ChangesNote, CupBadge, LeagueTable, TableKey } from "@/components/league-table";
import { useSiteUpdates } from "@/components/site-update";
import { Skeleton } from "@/components/ui/skeleton";
import { TableNotes } from "@/components/league-facts";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { track } from "@/lib/analytics";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { formatDistanceToNow } from "date-fns";

const BADGES = [
  ["Still in Europe", [["UCL", "Champions League"], ["UEL", "Europa League"], ["UECL", "Conference League"]]],
  ["Still in a domestic cup", [
    ["FA", "FA Cup"], ["CC", "Carabao Cup"], ["DFB", "DFB-Pokal"],
    ["CI", "Coppa Italia"], ["CdR", "Copa del Rey"], ["CdF", "Coupe de France"],
  ]],
] as const;

function LeagueSection({ league, updates }: { league: LeagueData; updates?: SiteUpdates }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = expanded ? Minimize2 : Maximize2;
  return (
    <section
      id={league.slug}
      data-competition={league.slug}
      className="league-section"
      aria-labelledby={`${league.slug}-name`}
      data-testid={`league-card-${league.slug}`}
    >
      <CompetitionBanner competition={league}>
        <button
          type="button"
          className="table-toggle"
          aria-expanded={expanded}
          aria-controls={`${league.slug}-table`}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${league.name} table`}
          onClick={() => setExpanded(!expanded)}
        >
          <span className="hidden sm:block">{expanded ? "Compact table" : "Expand table"}</span>
          <Icon size={17} />
        </button>
      </CompetitionBanner>
      <ChangesNote changes={league.changes} />
      <div className={`league-grid ${expanded ? "expanded" : ""}`}>
        <div id={`${league.slug}-table`} className="min-w-0 standings-panel">
          <LeagueTable standings={league.standings} changes={league.changes} notes={league.insights?.notes} detailed={expanded} />
        </div>
        <div className="league-notes"><TableNotes league={league} /></div>
        <LeaguePanel league={league} updates={updates} />
      </div>
    </section>
  );
}

function jumpToLeague(slug: string) {
  document.getElementById(slug)?.scrollIntoView({ block: "start" });
  document.getElementById(`${slug}-name`)?.focus({ preventScroll: true });
}

/** Highlights the league currently on screen and jumps between them. */
function LeagueNav({ leagues }: { leagues: LeagueData[] }) {
  const nav = useRef<HTMLElement>(null);
  const { slug } = useParams<{ slug?: string }>();
  const [current, setCurrent] = useState<string | undefined>(leagues[0]?.slug);
  useEffect(() => {
    const update = () => {
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1) {
        setCurrent(leagues.at(-1)?.slug);
        return;
      }
      const passed = leagues.filter(l => (document.getElementById(l.slug)?.getBoundingClientRect().top ?? Infinity) < 200);
      setCurrent((passed[passed.length - 1] ?? leagues[0])?.slug);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [leagues]);
  useEffect(() => {
    const bar = nav.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-current]');
    if (!bar || !tab) return;
    bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={nav} className="league-nav max-w-7xl mx-auto px-4" aria-label="Jump to a league">
      {leagues.map(league => (
        <Link
          key={league.slug}
          href={`/league/${league.slug}`}
          aria-label={league.name}
          aria-current={current === league.slug ? "location" : undefined}
          data-competition={league.slug}
          onClick={event => {
            track("league-jump", { league: league.name });
            // Selecting the same URL again should still return to its heading.
            if (slug === league.slug) {
              event.preventDefault();
              jumpToLeague(slug);
            }
          }}
        >
          {league.logo && <img alt="" src={league.logo.replace("/500-dark/", "/500/")} className="w-6 h-6 object-contain" />}
          {league.slug === "eng.1" ? <span>Premier<span className="hidden sm:inline"> League</span></span> : league.name}
        </Link>
      ))}
    </nav>
  );
}

function LoadingSection() {
  return (
    <div className="py-8 border-b border-border">
      <Skeleton className="w-56 h-9 mb-4" />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Skeleton className="h-[550px]" />
        <Skeleton className="h-[320px]" />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { slug } = useParams<{ slug?: string }>();
  if (slug && !leagueSlugs.some(key => key === slug)) return <NotFound />;
  return <LeagueDashboard slug={slug} />;
}

function LeagueDashboard({ slug }: { slug?: string }) {
  const { refetchInterval } = useAutoRefresh();
  const { data, error, refetch } = useCachedQuery<DashboardData>({
    queryKey: ["/api/dashboard"],
    refetchInterval,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (!data) return;
    return scheduleFixtureChecks(data.leagues.flatMap(l => [...l.nextMatches, ...l.upcomingMatches, ...l.recentMatches]), () => void refetch());
  }, [data, refetch]);

  const updates = useSiteUpdates();
  const now = useFixtureClock();
  const target = data?.leagues.find(league => league.slug === slug)?.slug;
  // Only jump when the destination changes or first becomes available, never on a data refresh.
  useEffect(() => {
    if (target) jumpToLeague(target);
  }, [target]);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        active="leagues"
        status={data?.lastUpdated && `Tables read ${formatDistanceToNow(new Date(data.lastUpdated), { addSuffix: true })}`}
      >
        {data && <LeagueNav leagues={data.leagues} />}
      </SiteHeader>

      <main className="max-w-7xl mx-auto px-2 sm:px-4">
        <h1 className="sr-only">League standings and results</h1>
        {error && !data && <p className="text-center py-12 text-destructive text-base">Failed to load data. Retrying...</p>}
        {!data
          ? [...Array(2)].map((_, i) => <LoadingSection key={i} />)
          : data.leagues.map(league => (
              <LeagueSection key={league.slug} league={leagueFixtures(league, now)} updates={updates} />
            ))}

        <section className="py-8 border-t border-border space-y-4" aria-label="Key">
          {BADGES.map(([title, cups]) => (
            <div key={title} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{title}</span>
              {cups.map(([code, name]) => (
                <span key={code} className="flex items-center gap-1.5">
                  <CupBadge code={code} />
                  {name}
                </span>
              ))}
            </div>
          ))}
          <TableKey />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
