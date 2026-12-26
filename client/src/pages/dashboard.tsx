import { CompetitionBanner } from "@/components/competition-banner";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { HEADLINES, type Article, type DashboardData, type LeagueData, type SiteUpdates } from "@shared/schema";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowDown, Activity, Newspaper, CalendarDays, ChartNoAxesColumn } from "lucide-react";
import { ChangesNote, CupBadge, LeagueTable, ReadTimes, TableKey } from "@/components/league-table";
import { hasUpdate, UpdateBody, useSiteUpdates } from "@/components/site-update";
import { Skeleton } from "@/components/ui/skeleton";
import { hasFacts, LeagueFacts, TableNotes } from "@/components/league-facts";
import { isLive, MatchList } from "@/components/match-list";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { linkSite, track } from "@/lib/analytics";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { formatDistanceToNow } from "date-fns";

const BADGES = [
  ["Still in Europe", [["UCL", "Champions League"], ["UEL", "Europa League"], ["UECL", "Conference League"]]],
  ["Still in a domestic cup", [
    ["FA", "FA Cup"], ["CC", "Carabao Cup"], ["DFB", "DFB-Pokal"],
    ["CI", "Coppa Italia"], ["CdR", "Copa del Rey"], ["CdF", "Coupe de France"],
  ]],
] as const;

function Block({ title, note, className = "", children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  const Icon = title === "The races" ? ChartNoAxesColumn
    : title === "Headlines" || title === "Latest update" ? Newspaper
    : title === "Next matches" ? CalendarDays : Activity;
  return (
    <section className={`match-block px-4 py-3 border-b border-border last:border-0 ${className}`}>
      <div className="flex items-baseline justify-between gap-3 mb-2.5">
        <h3 className="flex items-center gap-2 font-bold text-foreground"><Icon size={17} className="competition-ink" />{title}</h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function News({ articles, league }: { articles: Article[]; league: string }) {
  return (
    <ul className="space-y-2.5">
      {articles.map(article => (
        <li key={article.id}>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block group"
            onClick={() => track("news-click", { league, site: linkSite(article.url) })}
            data-testid={`news-${article.id}`}
          >
            <p className="text-sm leading-snug text-foreground group-hover:text-primary group-hover:underline">{article.headline}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {article.source}, {formatDistanceToNow(new Date(article.published), { addSuffix: true })}
            </p>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Whether a scrolling box has more below what is showing. */
function useMoreBelow() {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const check = () => {
    const box = ref.current;
    if (box) setMore(box.scrollHeight - box.scrollTop - box.clientHeight > 24);
  };
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(check);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, more, check };
}

/** Leading results shown before everything else: three beside the table, two above it on a phone. */
const TOP = 3;
const TOP_PHONE = 2;

function LeagueSection({ league, updates }: { league: LeagueData; updates?: SiteUpdates }) {
  const { latestResults, nextMatches } = league;
  const news = league.news.slice(0, HEADLINES);
  const races = hasFacts(league);
  // A new round is under way: its results lead, and the last round follows
  const mixed = latestResults.some(m => m.earlierRound);
  const title = mixed ? "Latest results" : "Biggest results";
  const rest = useRef<HTMLParagraphElement>(null);
  const { ref: panel, more, check } = useMoreBelow();
  const [open, setOpen] = useState(false); // phones only: fixtures and headlines wait behind a button
  const extra = open ? "" : "hidden lg:block";
  const scrolled = useRef(false);
  const countScroll = () => {
    if (scrolled.current) return;
    scrolled.current = true;
    track("panel-scroll", { league: league.name });
  };
  return (
    <section
      id={league.slug}
      data-competition={league.slug}
      className="league-section"
      aria-labelledby={`${league.slug}-name`}
      data-testid={`league-card-${league.slug}`}
    >
      <CompetitionBanner competition={league} />
      {/* On phones the panel is far below the table, so the races and the results that mattered come first */}
      {(races || latestResults.length > 0) && (
        <div className="lg:hidden mb-3 match-panel">
          {races && <Block title="The races" className="races"><LeagueFacts league={league} /></Block>}
          {latestResults.length > 0 && <Block title={title}><MatchList matches={latestResults.slice(0, TOP_PHONE)} /></Block>}
        </div>
      )}
      <ChangesNote changes={league.changes} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-x-5 lg:gap-y-3">
        <div className="min-w-0 standings-panel">
          <LeagueTable standings={league.standings} changes={league.changes} notes={league.insights?.notes} />
        </div>
        <div className="empty:hidden lg:row-start-2"><TableNotes league={league} /></div>
        {/* On desktop the table sets the height and this scrolls inside it; on phones it is part of the page */}
        <div className="relative match-panel lg:col-start-2 lg:row-start-1 lg:min-h-[26rem]">
          <div
            ref={panel}
            className="lg:absolute lg:inset-0 lg:overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            role="region"
            aria-label={`${league.name} news and matches`}
            tabIndex={0}
            onScroll={() => { countScroll(); check(); }}
            data-testid={`panel-${league.slug}`}
          >
            {latestResults.length > 0 && (
              <Block title={title} className="hidden lg:block"><MatchList matches={latestResults.slice(0, TOP)} /></Block>
            )}
            {hasUpdate(updates, league.slug) && <Block title="Latest update"><UpdateBody data={updates} scope={league.slug} /></Block>}
            {races && <Block title="The races" className="races hidden lg:block"><LeagueFacts league={league} /></Block>}
            {latestResults.length > TOP_PHONE && (
              <Block title="Other results" note={mixed ? "New round first, then by size" : "Biggest first"} className={latestResults.length > TOP ? "" : "lg:hidden"}>
                <div className="lg:hidden"><MatchList matches={latestResults.slice(TOP_PHONE)} /></div>
                <div className="hidden lg:block"><MatchList matches={latestResults.slice(TOP)} /></div>
              </Block>
            )}
            {nextMatches.length > 0 && (
              <Block title={nextMatches.some(isLive) ? "Live and next" : "Next matches"} note="Most at stake first" className={extra}>
                <p ref={rest} tabIndex={-1} className="-mt-1 mb-3 text-xs text-muted-foreground outline-none">
                  {nextMatches.some(m => m.odds?.homePct != null)
                    ? "% is the chance to win in 90 minutes, from DraftKings odds. The rest is the draw."
                    : "Win chances appear once DraftKings has odds."}
                </p>
                <MatchList matches={nextMatches} />
              </Block>
            )}
            {news.length > 0 && <Block title="Headlines" className={extra}><News articles={news} league={league.name} /></Block>}
            <div className={`px-4 py-3 ${extra}`}>
              <ReadTimes league={league} />
            </div>
            {!open && (
              <button
                type="button"
                className="lg:hidden w-full px-4 py-3.5 flex items-center justify-center gap-1.5 text-sm font-medium text-foreground"
                onClick={() => { flushSync(() => setOpen(true)); rest.current?.focus({ preventScroll: true }); track("panel-open", { league: league.name }); }}
              >
                {nextMatches.some(isLive) ? "Live now, next matches and headlines" : "Next matches and headlines"} <ArrowDown className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {more && (
            <div className="hidden lg:flex pointer-events-none absolute inset-x-0 bottom-0 h-16 items-end justify-center pb-2 bg-gradient-to-t from-card via-card/85 to-transparent text-xs text-muted-foreground" aria-hidden="true">
              <span className="flex items-center gap-1">More below <ArrowDown className="w-3 h-3" /></span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Highlights the league currently on screen and jumps between them. */
function LeagueNav({ leagues }: { leagues: LeagueData[] }) {
  const nav = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(leagues[0]?.slug);
  useEffect(() => {
    const update = () => {
      const passed = leagues.filter(l => (document.getElementById(l.slug)?.getBoundingClientRect().top ?? Infinity) < 200);
      setCurrent((passed[passed.length - 1] ?? leagues[0])?.slug);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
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
        <button
          key={league.slug}
          type="button"
          aria-current={current === league.slug ? "true" : undefined}
          data-competition={league.slug}
          onClick={() => {
            track("league-jump", { league: league.name });
            document.getElementById(league.slug)?.scrollIntoView();
            document.getElementById(`${league.slug}-name`)?.focus({ preventScroll: true }); // so Tab carries on from there
          }}
        >
          {league.logo && <img alt="" src={league.logo.replace("/500-dark/", "/500/")} className="w-6 h-6 object-contain" />}
          {league.name}
        </button>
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
  const { refetchInterval } = useAutoRefresh();
  const { data, error } = useCachedQuery<DashboardData>({
    queryKey: ["/api/dashboard"],
    refetchInterval,
    staleTime: 60_000,
  });

  const updates = useSiteUpdates();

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
              <LeagueSection key={league.slug} league={league} updates={updates} />
            ))}

        <section className="py-8 border-t border-border space-y-4" aria-label="Key">
          {/* Shown at the same widths as the badges themselves */}
          {BADGES.map(([title, cups]) => (
            <div key={title} className="hidden sm:flex lg:hidden xl:flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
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
