import { useRef, useState, type ReactNode } from "react";
import { formatDistanceToNow } from "date-fns";
import { Activity, CalendarDays, ChartNoAxesColumn, Newspaper, type LucideIcon } from "lucide-react";
import type { Article, LeagueData, Match, SiteUpdates } from "@shared/schema";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { linkSite, track } from "@/lib/analytics";
import { hasFacts, LeagueFacts } from "./league-facts";
import { ReadTimes } from "./league-table";
import { isPlaying, PENDING } from "@shared/fixture-status";
import { MatchList } from "./match-list";
import { hasUpdate, UpdateBody } from "./site-update";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

function Block({ title, icon: Icon = Activity, className = "", children }: {
  title: string; icon?: LucideIcon; className?: string; children: ReactNode;
}) {
  return (
    <section className={`match-block px-4 py-3 border-b border-border last:border-0 ${className}`}>
      <h3 className="flex items-center gap-2 font-bold mb-2.5">
        <Icon size={17} className="competition-ink" />{title}
      </h3>
      {children}
    </section>
  );
}

function News({ articles, league, images = false }: { articles: Article[]; league: string; images?: boolean }) {
  return (
    <ul className="space-y-3">
      {articles.map(article => (
        <li key={article.id}>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex gap-3 group"
            onClick={() => track("news-click", { league, site: linkSite(article.url) })}
            data-testid={`news-${article.id}`}
          >
            {images && article.imageUrl && (
              <img src={article.imageUrl} alt="" className="w-20 h-14 object-cover rounded shrink-0" loading="lazy" />
            )}
            <div>
              <p className="text-sm leading-snug text-foreground group-hover:text-primary group-hover:underline">{article.headline}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {article.source}, {formatDistanceToNow(new Date(article.published), { addSuffix: true })}
              </p>
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}

// The dashboard filters repeated stories and caps each league at six. Request the full
// feed only while this league's News tab is open, keeping its highlights as a fallback.
function LeagueNews({ league }: { league: LeagueData }) {
  const { refetchInterval } = useAutoRefresh();
  const { data, isFetching, error } = useCachedQuery<LeagueData>({
    queryKey: ["/api/league", league.slug],
    refetchInterval,
    staleTime: 60_000,
  });
  const articles = data?.news ?? league.news;
  return (
    <Block title="Headlines" icon={Newspaper}>
      {articles.length > 0 && <News articles={articles} league={league.name} images />}
      <p role="status" className="text-xs text-muted-foreground mt-2 empty:hidden">
        {!data && isFetching ? "Loading league news…" : !data && error ? "The full news feed is unavailable." :
          !articles.length ? "No news available." : null}
      </p>
    </Block>
  );
}

function Fixtures({ matches }: { matches: Match[] }) {
  const active = matches.filter(m => m.status !== PENDING);
  const pending = matches.filter(m => m.status === PENDING);
  return (
    <>
      {active.length > 0 && <Block title={active.some(isPlaying) ? "Live and next" : "Next matches"} icon={CalendarDays}>
        <p className="mb-3 text-xs text-muted-foreground">
          {active.some(m => m.odds?.homePct != null)
            ? "Win and draw chances are for 90 minutes, from DraftKings odds."
            : "Win chances appear once DraftKings has odds."}
        </p>
        <MatchList matches={active} />
      </Block>}
      {pending.length > 0 && <Block title="Unconfirmed scores"><MatchList matches={pending} /></Block>}
    </>
  );
}

function MatchArchive({ league, fixtures }: { league: LeagueData; fixtures: boolean }) {
  const [limit, setLimit] = useState(10);
  const featured = fixtures ? league.nextMatches : league.latestResults;
  const all = fixtures ? league.upcomingMatches : league.recentMatches;
  const shown = new Set(featured.map(match => match.id));
  const rest = all.filter(match => !shown.has(match.id));
  const latest = fixtures ? [] : featured.filter(match => !match.earlierRound);
  const previous = fixtures ? [] : featured.filter(match => match.earlierRound);
  if (!featured.length && !rest.length) {
    return <p className="p-4 text-sm text-muted-foreground">{fixtures ? "No upcoming fixtures." : "No recent results."}</p>;
  }
  return (
    <>
      {fixtures && featured.length > 0 && <Fixtures matches={featured} />}
      {latest.length > 0 && <Block title="Latest results"><MatchList matches={latest} /></Block>}
      {previous.length > 0 && <Block title="Last round"><MatchList matches={previous} /></Block>}
      {rest.length > 0 && (
        <Block title={fixtures ? "Later fixtures" : "Earlier results"} icon={fixtures ? CalendarDays : Activity}>
          <MatchList matches={rest.slice(0, limit)} />
          {rest.length > limit && (
            <button type="button" className="w-full mt-3 py-2 rounded-md font-semibold text-sm competition-tint competition-ink"
              onClick={() => setLimit(value => value + 10)}>
              Show {Math.min(rest.length - limit, 10)} more {fixtures ? "fixtures" : "results"}
            </button>
          )}
        </Block>
      )}
    </>
  );
}

function Overview({ league, updates }: { league: LeagueData; updates?: SiteUpdates }) {
  const { latestResults, nextMatches, news } = league;
  const races = hasFacts(league);
  const title = latestResults.some(m => m.earlierRound) ? "Latest results" : "Biggest results";
  return (
    <div className="flex flex-col">
      {latestResults.length > 0 && (
        <Block title={title} className="overview-results">
          <MatchList matches={latestResults.slice(0, 3)} />
        </Block>
      )}
      {hasUpdate(updates, league.slug) && <Block title="Latest update" icon={Newspaper}><UpdateBody data={updates} scope={league.slug} /></Block>}
      {races && (
        <Block title="The races" icon={ChartNoAxesColumn} className="races -order-1 lg:order-none">
          <LeagueFacts league={league} />
        </Block>
      )}
      <div className="hidden lg:block">
        {latestResults.length > 3 && <Block title="Other results"><MatchList matches={latestResults.slice(3)} /></Block>}
        {nextMatches.length > 0 && <Fixtures matches={nextMatches} />}
        {news.length > 0 && <Block title="Headlines" icon={Newspaper}><News articles={news} league={league.name} /></Block>}
      </div>
      <div className="px-4 py-3"><ReadTimes league={league} /></div>
    </div>
  );
}

export function LeaguePanel({ league, updates }: { league: LeagueData; updates?: SiteUpdates }) {
  const scrolled = useRef(false);
  const live = league.nextMatches.some(isPlaying);
  return (
    <Tabs defaultValue="overview" className="match-panel" data-testid={`panel-${league.slug}`}
      onValueChange={() => track("panel-open", { league: league.name })}>
      <TabsList aria-label={`${league.name} news and matches`} className="league-tabs">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="results">Results</TabsTrigger>
        <TabsTrigger value="fixtures">{live && <span className="live-dot" aria-label="Live matches" />}Fixtures</TabsTrigger>
        <TabsTrigger value="news">News</TabsTrigger>
      </TabsList>
      {["overview", "results", "fixtures", "news"].map(view => (
        <TabsContent key={view} value={view} className="league-feed" data-view={view}
          onScroll={() => {
            if (scrolled.current) return;
            scrolled.current = true;
            track("panel-scroll", { league: league.name });
          }}>
          {view === "overview" ? <Overview league={league} updates={updates} /> :
            view === "news" ? <LeagueNews league={league} /> :
            <MatchArchive league={league} fixtures={view === "fixtures"} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}
