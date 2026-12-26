import { breakable } from "@/lib/utils";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { LEAGUES, type Article, type LeagueData, type LeagueSlug, type Match } from "@shared/schema";
import { Link, useParams } from "wouter";
import { useEffect } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { ChangesNote, COMP_COLORS, LeagueTable, ReadTimes, TableKey } from "@/components/league-table";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { hasFacts, LeagueFacts, TableNotes } from "@/components/league-facts";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { hasUpdate, UpdateBody, useSiteUpdates } from "@/components/site-update";
import { calledOff, ReasonText } from "@/components/match-list";
import { linkSite, track } from "@/lib/analytics";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { formatDistanceToNow, format, parseISO } from "date-fns";

// Competition full names for legend
const COMP_NAMES: Record<string, string> = {
  "UCL": "Champions League",
  "UEL": "Europa League",
  "UECL": "Conference League",
  "FA": "FA Cup",
  "CC": "Carabao Cup",
  "DFB": "DFB-Pokal",
  "CI": "Coppa Italia",
  "CdR": "Copa del Rey",
  "CdF": "Coupe de France",
};

// Map league slugs to their domestic cup abbreviations
const LEAGUE_CUP_KEYS: Record<string, string[]> = {
  "eng.1": ["FA", "CC"],
  "ger.1": ["DFB"],
  "ita.1": ["CI"],
  "esp.1": ["CdR"],
  "fra.1": ["CdF"],
};

function MatchCard({ match }: { match: Match }) {
  const isFinished = match.status.toLowerCase().includes("full") || match.status.toLowerCase().includes("final");
  const isLive = match.status.toLowerCase().includes("progress") || match.status.toLowerCase().includes("half");
  const off = calledOff(match);
  const isScheduled = !isFinished && !isLive;

  let dateStr = "";
  try {
    const d = parseISO(match.date);
    dateStr = match.timeTbc ? `${format(d, "EEE MMM d")}, time TBC` : format(d, "EEE MMM d, h:mm a");
  } catch {
    dateStr = match.date;
  }

  return (
    <div className={`py-2.5 px-2 sm:px-3 rounded-lg ${
      isLive ? 'bg-primary/5 border border-primary/20' :
      'bg-accent/30'
    }`}>
    <div className="flex items-center gap-2 sm:gap-3">
      <div className="flex-1 min-w-0 text-right">
        <div className="flex items-center justify-end gap-2">
          <div className="flex flex-col items-end min-w-0">
            <span className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{breakable(match.homeTeam.name)}</span>
          </div>
          {match.homeTeam.logo && (
            <img src={match.homeTeam.logo} alt="" className="w-5 h-5 flex-shrink-0 object-contain" loading="lazy" crossOrigin="anonymous" />
          )}
        </div>
      </div>
      <div className="flex flex-col items-center min-w-[64px] text-center">
        {isScheduled ? (
          <>
            <span className="text-sm font-medium text-muted-foreground">vs</span>
            <span className={`text-xs ${off ? "text-amber-300" : "text-muted-foreground"}`}>{off ?? dateStr.split(", ").map(part => <span key={part} className="block sm:inline whitespace-nowrap">{part} </span>)}</span>
          </>
        ) : (
          <>
            <span className={`text-sm font-bold tabular-nums ${isLive ? 'text-primary' : 'text-foreground'}`}>
              {match.homeTeam.score == null || match.awayTeam.score == null ? "No score yet" : `${match.homeTeam.score} - ${match.awayTeam.score}`}
            </span>
            <span className={`text-xs ${isLive ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
              {isLive ? '● LIVE' : dateStr.split(",")[0]}
            </span>
          </>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {match.awayTeam.logo && (
            <img src={match.awayTeam.logo} alt="" className="w-5 h-5 flex-shrink-0 object-contain" loading="lazy" crossOrigin="anonymous" />
          )}
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{breakable(match.awayTeam.name)}</span>
          </div>
        </div>
      </div>
    </div>
    {isScheduled && !off && match.odds?.homePct != null && (
      <dl className="mt-1.5 flex justify-center gap-x-4 text-[13px] text-muted-foreground tabular-nums" data-testid={`odds-${match.id}`}>
        {([["Home", match.odds.homePct], ["Draw", match.odds.drawPct], ["Away", match.odds.awayPct]] as const).map(([name, pct]) => (
          <div key={name} className="flex gap-1"><dt>{name}</dt><dd className="font-medium text-foreground">{pct}%</dd></div>
        ))}
      </dl>
    )}
    {match.reason && <p className="mt-1.5 text-center text-[13px]"><ReasonText reason={match.reason} /></p>}
    </div>
  );
}

function MatchGroup({ title, matches }: { title: string; matches: Match[] }) {
  if (matches.length === 0) return null;
  return (
    <section className="mb-6 max-w-3xl">
      <h2 className="text-[15px] font-semibold text-foreground mb-2.5">{title}</h2>
      <div className="space-y-2">{matches.map(match => <MatchCard key={match.id} match={match} />)}</div>
    </section>
  );
}

function NewsCard({ article, league }: { article: Article; league: string }) {
  let timeAgo = "";
  try {
    timeAgo = formatDistanceToNow(parseISO(article.published), { addSuffix: true });
  } catch {
    timeAgo = "";
  }

  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="block group"
      onClick={() => track("news-click", { league, site: linkSite(article.url) })}
      data-testid={`news-article-${article.id}`}
    >
      <Card className="bg-card border-card-border overflow-hidden hover:border-primary/30 transition-colors">
        <div className="flex gap-3 p-3">
          {article.imageUrl && (
            <img
              src={article.imageUrl}
              alt=""
              className="w-20 h-14 object-cover rounded flex-shrink-0"
              loading="lazy"
              crossOrigin="anonymous"
            />
          )}
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-medium text-foreground group-hover:text-primary transition-colors line-clamp-3 sm:line-clamp-2 leading-snug">
              {article.headline}
            </h3>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-muted-foreground">{article.source}</span>
              {timeAgo && <span className="text-xs text-muted-foreground">· {timeAgo}</span>}
              <ExternalLink className="w-3 h-3 text-muted-foreground ml-auto" />
            </div>
          </div>
        </div>
      </Card>
    </a>
  );
}

export default function LeagueDetail() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug || "eng.1";
  const { refetchInterval } = useAutoRefresh();
  const updates = useSiteUpdates();
  useEffect(() => {
    const league = LEAGUES[slug as LeagueSlug]?.name;
    if (league) track("league-page", { league });
  }, [slug]);

  const { data, isFetching } = useCachedQuery<LeagueData>({
    queryKey: ["/api/league", slug],
    refetchInterval,
    staleTime: 60_000,
  });

  if (!data && isFetching) {
    return (
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-50 bg-background/80 backdrop-blur-md border-b border-border">
          <div className="max-w-7xl mx-auto px-4 py-3">
            <Skeleton className="w-48 h-6" />
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
          <Skeleton className="w-full h-48" />
          <Skeleton className="w-full h-96" />
        </main>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">League not found</p>
      </div>
    );
  }

  const latestIds = new Set(data.latestResults.map(m => m.id));
  const earlier = data.recentMatches.filter(m => !latestIds.has(m.id));
  const nextIds = new Set(data.nextMatches.map(m => m.id));
  const later = data.upcomingMatches.filter(m => !nextIds.has(m.id));

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader active="leagues" />

      <main className="max-w-7xl mx-auto px-4 pt-4 pb-6 space-y-3">
        <div>
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-2" data-testid="back-button">
            <ArrowLeft className="w-4 h-4" /> All leagues
          </Link>
          <div className="flex items-center gap-3">
            {data.logo && <img src={data.logo} alt="" className="w-7 h-7 object-contain" crossOrigin="anonymous" />}
            <h1 className="font-display text-2xl font-semibold leading-none text-foreground">{data.name}</h1>
          </div>
        </div>

        {/* Tabbed content */}
        <Tabs defaultValue="standings" className="w-full">
          <TabsList className="bg-muted">
            <TabsTrigger value="standings" data-testid="tab-standings">Standings</TabsTrigger>
            <TabsTrigger value="upcoming" data-testid="tab-upcoming">Upcoming</TabsTrigger>
            <TabsTrigger value="results" data-testid="tab-results">Results</TabsTrigger>
            <TabsTrigger value="news" data-testid="tab-news">News</TabsTrigger>
          </TabsList>

          <TabsContent value="standings" className="mt-2">
            {hasFacts(data) && (
              <section className="md:hidden mb-6">
                <h2 className="text-[15px] font-semibold text-foreground mb-2.5">The races</h2>
                <LeagueFacts league={data} />
              </section>
            )}
            <ChangesNote changes={data.changes} />
            <Card className="bg-card border-card-border overflow-hidden">
              <LeagueTable standings={data.standings} changes={data.changes} notes={data.insights?.notes} detailed />
            </Card>
            <div className="mt-3 empty:hidden"><TableNotes league={data} /></div>
            <div className="mt-6 grid gap-8 md:grid-cols-2">
              {hasUpdate(updates, slug) && (
                <section>
                  <h2 className="text-[15px] font-semibold text-foreground mb-2.5">Latest update</h2>
                  <UpdateBody data={updates} scope={slug} />
                </section>
              )}
              <section>
                {hasFacts(data) && (
                  <div className="hidden md:block mb-3">
                    <h2 className="text-[15px] font-semibold text-foreground mb-2.5">The races</h2>
                    <LeagueFacts league={data} />
                  </div>
                )}
                <div><ReadTimes league={data} /></div>
              </section>
            </div>
            <div className="mt-6"><TableKey league={data} /></div>
            {/* Competition badge legend */}
            <div className="border border-border rounded-lg px-3 py-2 mt-3">
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 items-center">
                <span className="text-xs font-medium text-muted-foreground">Still in:</span>
                {["UCL", "UEL", "UECL", ...(LEAGUE_CUP_KEYS[slug] || [])].map((key) => (
                  <span key={key} className="flex items-center gap-1 text-xs">
                    <span className={`font-bold px-1 py-0 rounded border leading-tight ${COMP_COLORS[key] || "bg-muted text-muted-foreground border-border"}`}>{key}</span>
                    <span className="text-muted-foreground">{COMP_NAMES[key] || key}</span>
                  </span>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="upcoming" className="mt-4">
            {data.nextMatches.length + later.length > 0 ? (
              <>
                <p className="mb-4 max-w-3xl text-xs text-muted-foreground">
                  {[...data.nextMatches, ...later].some(m => m.odds?.homePct != null)
                    ? "Chances are for the result after 90 minutes, from DraftKings odds. They appear once a match has odds."
                    : "Win chances appear once DraftKings has odds."}
                </p>
                <MatchGroup title="Next matches, most at stake first" matches={data.nextMatches} />
                <MatchGroup title="Later" matches={later} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No upcoming matches scheduled</p>
            )}
          </TabsContent>

          <TabsContent value="results" className="mt-4">
            {data.recentMatches.length > 0 ? (
              <>
                <MatchGroup
                  title={data.latestResults.some(m => m.earlierRound) ? "New round, biggest first" : "Latest results, biggest first"}
                  matches={data.latestResults.filter(m => !m.earlierRound)}
                />
                <MatchGroup title="Last round, biggest first" matches={data.latestResults.filter(m => m.earlierRound)} />
                <MatchGroup title="Earlier" matches={earlier} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No recent matches</p>
            )}
          </TabsContent>

          <TabsContent value="news" className="mt-4">
            {data.news.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.news.map((article) => (
                  <NewsCard key={article.id} article={article} league={data.name} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No news available</p>
            )}
          </TabsContent>
        </Tabs>
      </main>

      <SiteFooter />
    </div>
  );
}
