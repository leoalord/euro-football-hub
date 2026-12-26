import { useState, type ReactNode } from "react";
import { format } from "date-fns";
import { CalendarDays, Newspaper, Activity } from "lucide-react";
import { isPlaying, PENDING, checkedMatch } from "@shared/fixture-status";
import type { Article, CupSchedule, EuropeanCupData, DomesticCupData, DomesticCupMatch } from "@shared/schema";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { useFixtureClock } from "@/hooks/use-fixture-clock";
import { TeamCrest } from "./team-crest";
import { CompetitionTabsList, News } from "./competition-feed";
import { Tabs, TabsContent } from "./ui/tabs";

type Cup = EuropeanCupData | DomesticCupData;

function CupNews({ cup }: { cup: Cup }) {
  const { data, error, refetch } = useCachedQuery<Article[]>({
    queryKey: ["/api/cups", cup.slug, "news"], staleTime: 15 * 60_000,
  });
  return (
    <section className="p-4">
      <h3 className="mb-3 flex items-center gap-2 font-bold"><Newspaper size={17} className="competition-ink" />Headlines</h3>
      {data?.length ? <News articles={data} league={cup.name} images /> :
        <p role="status" className="text-sm text-muted-foreground">
          {error ? <>News unavailable. <button className="underline" onClick={() => void refetch()}>Try again</button></> :
            data ? "No recent headlines for this cup." : "Loading headlines…"}
        </p>}
    </section>
  );
}

function CupGame({ match, result }: { match: DomesticCupMatch; result: boolean }) {
  const { homeTeam, awayTeam, odds, status, round, note } = match;
  const live = isPlaying(match);
  const pending = status === PENDING;
  const played = result || live;
  const time = live ? "Live" : pending ? PENDING : result ? "FT" :
    match.timeTbc ? "Time TBC" : format(new Date(match.date), "h:mm a");
  const side = (team: typeof homeTeam, chance?: number) => (
    <div className="flex items-center gap-2 min-w-0">
      {team.logo && <TeamCrest src={team.logo} className="w-4 h-4 object-contain shrink-0" />}
      <span className={team.winner ? "font-semibold" : ""}>{team.name}</span>
      <span className="ml-auto tabular-nums whitespace-nowrap">
        {played ? <>
          {team.penaltyScore != null && <span className="text-xs text-muted-foreground mr-2">({team.penaltyScore})</span>}
          <strong>{team.score ?? "–"}</strong>
        </> : chance != null ? `${chance}%` : ""}
      </span>
    </div>
  );
  return (
    <li className="flex gap-3 py-3" data-testid={`cup-match-${match.id}`}>
      <div className="w-20 shrink-0 text-xs text-muted-foreground space-y-1">
        <div className={live ? "font-bold text-rose-600 dark:text-rose-300" : "font-semibold"}>{time}</div>
        {round && <div>{round}</div>}
        {homeTeam.penaltyScore != null && <div>Penalties</div>}
      </div>
      <div className="flex-1 min-w-0 text-sm space-y-1">
        {side(homeTeam, odds?.homePct)}
        {side(awayTeam, odds?.awayPct)}
        {!played && odds?.drawPct != null && <p className="text-right text-xs text-muted-foreground">Draw {odds.drawPct}%</p>}
        {!pending && note && note !== round && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    </li>
  );
}

function CupGames({ cup, results }: { cup: Cup; results: boolean }) {
  const [limit, setLimit] = useState(16);
  const now = useFixtureClock();
  const { data, error, refetch } = useCachedQuery<CupSchedule>({
    queryKey: ["/api/cups", cup.slug, "matches"], staleTime: 60_000,
  });
  const matches = results ? data?.results : data?.fixtures;
  const groups = new Map<string, DomesticCupMatch[]>();
  for (const match of matches?.slice(0, limit) ?? []) {
    const day = format(new Date(match.date), "EEEE, MMM d, yyyy");
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(results ? match : checkedMatch(match, data?.readAt, now));
  }
  const Icon = results ? Activity : CalendarDays;
  return (
    <section className="px-4 py-3">
      <h3 className="flex items-center gap-2 mb-3 font-bold">
        <Icon size={17} className="competition-ink" />{results ? "Latest results" : "Fixtures"}
      </h3>
      {!results && matches?.some(m => m.odds?.homePct != null) &&
        <p className="text-xs text-muted-foreground mb-3">Win and draw chances are for 90 minutes, from DraftKings odds.</p>}
      {(!matches?.length || error) && <p role="status" className="text-sm text-muted-foreground">
        {error ? <>Couldn’t refresh matches. <button className="underline" onClick={() => void refetch()}>Try again</button></> :
          !matches ? "Loading matches…" : results ? "No results yet this season." : "No upcoming fixtures announced."}
      </p>}
      {[...groups].map(([day, games]) => (
        <div key={day}>
          <h4 className="competition-tint competition-ink px-2 py-1.5 rounded text-xs font-bold">{day}</h4>
          <ul className="divide-y divide-border">
            {games.map(match => <CupGame key={match.id} match={match} result={results} />)}
          </ul>
        </div>
      ))}
      {matches && matches.length > limit && (
        <button className="competition-tint competition-ink w-full rounded py-2 text-sm font-semibold" onClick={() => setLimit(n => n + 16)}>
          Show {Math.min(16, matches.length - limit)} more {results ? "results" : "fixtures"}
        </button>
      )}
    </section>
  );
}

export function CupTabs({ cup, detail, children }: { cup: Cup; detail?: boolean; children: ReactNode }) {
  const live = "recentResults" in cup ? cup.upcomingMatches.some(isPlaying) :
    cup.leaguePhase?.upcomingMatches.some(isPlaying) || cup.rounds.some(r => r.ties.some(t => t.matches.some(isPlaying)));
  return (
    <Tabs defaultValue="overview" className={detail ? "cup-detail-tabs" : "cup-tabs"} data-testid={`panel-${cup.slug}`}>
      <CompetitionTabsList name={cup.name} live={live} />
      <TabsContent className="mt-0" value="overview">{children}</TabsContent>
      {["results", "fixtures", "news"].map(view => (
        <TabsContent key={view} value={view} className="cup-feed mt-0">
          {view === "news" ? <CupNews cup={cup} /> : <CupGames cup={cup} results={view === "results"} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}
