import { useCachedQuery } from "@/hooks/use-cached-query";
import type { LeagueData, Match, Article } from "@shared/schema";
import { Link, useParams } from "wouter";
import { ArrowLeft, ExternalLink, Zap, AlertTriangle } from "lucide-react";
import { COMP_COLORS, FormIndicator, LeagueTable, ReadTimes, TableKey } from "@/components/league-table";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { LeagueFacts } from "@/components/league-facts";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { hasUpdate, UpdateBody, useSiteUpdates } from "@/components/site-update";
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
  const isScheduled = !isFinished && !isLive;

  let dateStr = "";
  try {
    const d = parseISO(match.date);
    dateStr = format(d, "EEE MMM d, h:mm a");
  } catch {
    dateStr = match.date;
  }

  return (
    <div className={`flex items-center gap-3 py-2.5 px-3 rounded-lg ${
      match.isUpset ? 'bg-amber-500/5 border border-amber-500/15' :
      isLive ? 'bg-primary/5 border border-primary/20' :
      'bg-accent/30'
    }`}>
      <div className="flex-1 text-right">
        <div className="flex items-center justify-end gap-2">
          <div className="flex flex-col items-end">
            <span className="text-sm font-medium text-foreground">{match.homeTeam.name}</span>
            {match.homeTeam.form && <FormIndicator form={match.homeTeam.form} />}
          </div>
          {match.homeTeam.logo && (
            <img src={match.homeTeam.logo} alt="" className="w-5 h-5 object-contain" loading="lazy" crossOrigin="anonymous" />
          )}
        </div>
      </div>
      <div className="flex flex-col items-center min-w-[64px]">
        {isScheduled ? (
          <>
            <span className="text-sm font-medium text-muted-foreground">vs</span>
            <span className="text-xs text-muted-foreground">{dateStr}</span>
          </>
        ) : (
          <>
            <span className={`text-sm font-bold tabular-nums ${isLive ? 'text-primary' : 'text-foreground'}`}>
              {match.homeTeam.score} - {match.awayTeam.score}
            </span>
            <span className={`text-xs ${isLive ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
              {isLive ? '● LIVE' : 'FT'}
            </span>
          </>
        )}
        {match.isUpset && (
          <div className="flex items-center gap-0.5 mt-0.5">
            <Zap className="w-2.5 h-2.5 text-amber-400" />
            <span className="text-[11px] text-amber-400 font-medium">UPSET</span>
          </div>
        )}
      </div>
      <div className="flex-1">
        <div className="flex items-center gap-2">
          {match.awayTeam.logo && (
            <img src={match.awayTeam.logo} alt="" className="w-5 h-5 object-contain" loading="lazy" crossOrigin="anonymous" />
          )}
          <div className="flex flex-col">
            <span className="text-sm font-medium text-foreground">{match.awayTeam.name}</span>
            {match.awayTeam.form && <FormIndicator form={match.awayTeam.form} />}
          </div>
        </div>
      </div>
      {/* Odds for upcoming */}
      {isScheduled && match.odds && (
        <div className="hidden sm:flex flex-col items-end text-xs text-muted-foreground">
          {match.odds.details && <span>{match.odds.details}</span>}
          {match.odds.overUnder && <span>O/U {match.odds.overUnder}</span>}
        </div>
      )}
    </div>
  );
}

function NewsCard({ article }: { article: Article }) {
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
            <h3 className="text-sm font-medium text-foreground group-hover:text-primary transition-colors line-clamp-2 leading-snug">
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

  const upsets = data.recentMatches.filter(m => m.isUpset);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader active="leagues" />

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        <div>
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4" data-testid="back-button">
            <ArrowLeft className="w-4 h-4" /> All leagues
          </Link>
          <div className="flex items-center gap-3">
            {data.logo && <img src={data.logo} alt="" className="w-10 h-10 object-contain" crossOrigin="anonymous" />}
            <h1 className="font-display text-3xl font-semibold leading-none text-foreground">{data.name}</h1>
          </div>
        </div>

        {/* Upset Alert Banner */}
        {upsets.length > 0 && (
          <Card className="bg-amber-500/5 border-amber-500/15 p-4">
            <div className="flex items-center gap-2 mb-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-amber-300">Recent Upsets</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {upsets.slice(0, 6).map(match => (
                <div key={match.id} className="flex items-center gap-2 text-sm bg-amber-500/5 rounded px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  <span className="font-medium text-foreground">
                    {match.homeTeam.abbreviation} {match.homeTeam.score}-{match.awayTeam.score} {match.awayTeam.abbreviation}
                  </span>
                  {match.upsetDetails && (
                    <span className="text-xs text-muted-foreground truncate">{match.upsetDetails}</span>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Tabbed content */}
        <Tabs defaultValue="standings" className="w-full">
          <TabsList className="bg-muted">
            <TabsTrigger value="standings" data-testid="tab-standings">Standings</TabsTrigger>
            <TabsTrigger value="upcoming" data-testid="tab-upcoming">Upcoming</TabsTrigger>
            <TabsTrigger value="results" data-testid="tab-results">Results</TabsTrigger>
            <TabsTrigger value="news" data-testid="tab-news">News</TabsTrigger>
          </TabsList>

          <TabsContent value="standings" className="mt-4">
            <Card className="bg-card border-card-border overflow-hidden">
              <LeagueTable standings={data.standings} detailed />
            </Card>
            <div className="mt-6 grid gap-8 md:grid-cols-2">
              {hasUpdate(updates, slug) && (
                <section>
                  <h2 className="text-[15px] font-semibold text-foreground mb-2.5">Latest update</h2>
                  <UpdateBody data={updates} scope={slug} />
                </section>
              )}
              <section>
                <h2 className="text-[15px] font-semibold text-foreground mb-2.5">The races</h2>
                <LeagueFacts league={data} />
                <div className="mt-3"><ReadTimes league={data} /></div>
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
            {data.upcomingMatches.length > 0 ? (
              <div className="space-y-2">
                {data.upcomingMatches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No upcoming matches scheduled</p>
            )}
          </TabsContent>

          <TabsContent value="results" className="mt-4">
            {data.recentMatches.length > 0 ? (
              <div className="space-y-2">
                {data.recentMatches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">No recent matches</p>
            )}
          </TabsContent>

          <TabsContent value="news" className="mt-4">
            {data.news.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.news.map((article) => (
                  <NewsCard key={article.id} article={article} />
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
