import { useCachedQuery } from "@/hooks/use-cached-query";
import type { Article, DashboardData, LeagueData, SiteUpdates } from "@shared/schema";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { COMP_COLORS, LeagueTable, ReadTimes, TableKey } from "@/components/league-table";
import { hasUpdate, UpdateBody, useSiteUpdates } from "@/components/site-update";
import { Skeleton } from "@/components/ui/skeleton";
import { LeagueFacts } from "@/components/league-facts";
import { MatchList } from "@/components/match-list";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { formatDistanceToNow } from "date-fns";

const BADGES = [
  ["Still in Europe", [["UCL", "Champions League"], ["UEL", "Europa League"], ["UECL", "Conference League"]]],
  ["Still in a domestic cup", [
    ["FA", "FA Cup"], ["CC", "Carabao Cup"], ["DFB", "DFB-Pokal"],
    ["CI", "Coppa Italia"], ["CdR", "Copa del Rey"], ["CdF", "Coupe de France"],
  ]],
] as const;

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="px-4 py-4 border-b border-border last:border-0">
      <div className="flex items-baseline justify-between gap-3 mb-2.5">
        <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function News({ articles }: { articles: Article[] }) {
  return (
    <ul className="space-y-2.5">
      {articles.map(article => (
        <li key={article.id}>
          <a href={article.url} target="_blank" rel="noopener noreferrer" className="block group" data-testid={`news-${article.id}`}>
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

function LeagueSection({ league, news, updates }: { league: LeagueData; news: Article[]; updates?: SiteUpdates }) {
  const upcoming = league.upcomingMatches.slice(0, 4);
  return (
    <section
      id={league.slug}
      className="scroll-mt-20 py-8 border-b border-border last:border-0"
      aria-labelledby={`${league.slug}-name`}
      data-testid={`league-card-${league.slug}`}
    >
      <div className="flex items-center gap-3 mb-4">
        {league.logo && <img src={league.logo} alt="" className="w-9 h-9 object-contain" crossOrigin="anonymous" />}
        <h2 id={`${league.slug}-name`} className="font-display text-3xl font-semibold leading-none text-foreground">{league.name}</h2>
        <Link
          href={`/league/${league.slug}`}
          className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground whitespace-nowrap"
          aria-label={`Full ${league.name} page`}
        >
          Full page <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] lg:gap-8">
        <LeagueTable standings={league.standings} />
        {/* On desktop the table sets the height and this scrolls inside it */}
        <div className="relative h-[26rem] lg:h-auto lg:min-h-[26rem]">
          <div
            className="absolute inset-0 overflow-y-auto rounded-lg border border-border bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            role="region"
            aria-label={`${league.name} news and matches`}
            tabIndex={0}
            data-testid={`panel-${league.slug}`}
          >
            {hasUpdate(updates, league.slug) && <Block title="Latest update"><UpdateBody data={updates} scope={league.slug} /></Block>}
            <Block title="The races"><LeagueFacts league={league} /></Block>
            {upcoming.length > 0 && (
              <Block title="Next matches" note={upcoming.some(m => m.odds?.homePct != null) ? "Win chance, DraftKings" : undefined}>
                <MatchList matches={upcoming} />
              </Block>
            )}
            {league.recentMatches.length > 0 && <Block title="Latest results"><MatchList matches={league.recentMatches.slice(0, 4)} /></Block>}
            {news.length > 0 && <Block title="Headlines"><News articles={news} /></Block>}
            <div className="px-4 py-3"><ReadTimes league={league} /></div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Highlights the league currently on screen and jumps between them. */
function LeagueNav({ leagues }: { leagues: LeagueData[] }) {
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
  return (
    <nav className="max-w-7xl mx-auto px-4 mt-1 flex gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Jump to a league">
      {leagues.map(league => (
        <button
          key={league.slug}
          type="button"
          aria-current={current === league.slug ? "true" : undefined}
          className={`py-2.5 text-sm sm:text-[15px] whitespace-nowrap border-b-2 transition-colors ${current === league.slug ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          onClick={() => document.getElementById(league.slug)?.scrollIntoView()}
        >
          {league.name}
        </button>
      ))}
    </nav>
  );
}

/** The feeds repeat general stories in several leagues, so stories unique to a league go first. */
function leagueNews(league: LeagueData, all: LeagueData[]): Article[] {
  const shared = (a: Article) => all.some(l => l.slug !== league.slug && l.news.some(n => n.url === a.url));
  return [...league.news.filter(a => !shared(a)), ...league.news.filter(shared)].slice(0, 4);
}

function LoadingSection() {
  return (
    <div className="py-8 border-b border-border">
      <Skeleton className="w-56 h-9 mb-4" />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Skeleton className="h-[600px]" />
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

      <main className="max-w-7xl mx-auto px-4">
        {error && !data && <p className="text-center py-12 text-destructive text-base">Failed to load data. Retrying...</p>}
        {!data
          ? [...Array(2)].map((_, i) => <LoadingSection key={i} />)
          : data.leagues.map(league => (
              <LeagueSection key={league.slug} league={league} news={leagueNews(league, data.leagues)} updates={updates} />
            ))}

        <section className="py-8 border-t border-border space-y-4" aria-label="Key">
          {BADGES.map(([title, cups]) => (
            <div key={title} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{title}</span>
              {cups.map(([code, name]) => (
                <span key={code} className="flex items-center gap-1.5">
                  <span className={`text-[11px] font-semibold px-1 leading-4 rounded-sm border ${COMP_COLORS[code]}`}>{code}</span>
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
