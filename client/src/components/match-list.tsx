import type { Match } from "@shared/schema";
import { format } from "date-fns";

/** Compact fixtures or results: one line per team, with the win chance or score on the right. */
export function MatchList({ matches }: { matches: Match[] }) {
  return (
    <ul className="divide-y divide-border">
      {matches.map(match => {
        const live = /progress|half/i.test(match.status);
        const { homeTeam, awayTeam, odds } = match;
        const played = homeTeam.score != null && awayTeam.score != null && !/scheduled/i.test(match.status);
        const kickoff = new Date(match.date);
        const row = (team: Match["homeTeam"], other: Match["homeTeam"], pct?: number) => {
          const lost = played && !live && team.score! < other.score!;
          return (
            <div className="flex items-center gap-2">
              <img src={team.logo} alt="" className="w-4 h-4 object-contain" loading="lazy" crossOrigin="anonymous" />
              <span className={`truncate ${lost ? "text-muted-foreground" : "text-foreground"}`} title={team.name}>{team.name}</span>
              <span className={`ml-auto tabular-nums ${played && !lost ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                {played ? team.score : pct != null ? `${pct}%` : ""}
              </span>
            </div>
          );
        };
        return (
          <li key={match.id} className="flex gap-3 py-2.5 first:pt-0 last:pb-0 text-sm">
            <div className="w-[5.5rem] flex-shrink-0 text-[13px] text-muted-foreground leading-5">
              {live ? <span className="text-primary font-medium">Live</span> : format(kickoff, "EEE MMM d")}
              {!played && <><br />{format(kickoff, "h:mm a")}</>}
              {match.isUpset && <><br /><span className="text-amber-300">Upset</span></>}
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              {row(homeTeam, awayTeam, odds?.homePct)}
              {row(awayTeam, homeTeam, odds?.awayPct)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
