import { isPlaying, PENDING } from "@shared/fixture-status";
import { TeamCrest } from "@/components/team-crest";
import { breakable } from "@/lib/utils";
import type { Match, MatchReason } from "@shared/schema";
import { format } from "date-fns";

function ReasonText({ reason }: { reason?: MatchReason }) {
  if (!reason) return null;
  return <span className={reason.kind === "surprise" ? "font-medium text-amber-800 dark:text-amber-300" : "text-foreground/80"}>{reason.text}</span>;
}

/** Called off or stopped: the listed kickoff no longer holds. */
const calledOff = (match: Match) => (/postpon|cancel|abandon|suspend|delay/i.exec(match.status) ? match.status : undefined);
const isOver = (match: Match) => /full|final|\bafter\b|penalt/i.test(match.status);

/** Compact fixtures or results: one line per team, with the win chance or score on the right. */
export function MatchList({ matches }: { matches: Match[] }) {
  return (
    <ul className="divide-y divide-border">
      {matches.map(match => {
        const live = isPlaying(match);
        const pending = match.status === PENDING;
        const { homeTeam, awayTeam, odds } = match;
        const played = homeTeam.score != null && awayTeam.score != null && !/scheduled/i.test(match.status);
        const over = isOver(match);
        const off = calledOff(match);
        const kickoff = new Date(match.date);
        const row = (team: Match["homeTeam"], other: Match["homeTeam"], pct?: number) => {
          const lost = played && !live && team.score! < other.score!;
          return (
            <div className="flex items-center gap-2">
              <TeamCrest src={team.logo} className="w-4 h-4 object-contain" />
              <span className={`min-w-0 leading-snug ${lost ? "text-muted-foreground" : "text-foreground"}`} title={team.name}>{breakable(team.name)}</span>
              <span className={`ml-auto tabular-nums ${played ? "score" : "text-muted-foreground"} ${played && !lost ? "score-strong" : ""}`}>
                {played ? team.score : pct != null && !over && !off ? `${pct}%` : ""}
              </span>
            </div>
          );
        };
        return (
          <li key={match.id} className="flex gap-3 py-2.5 first:pt-0 last:pb-0 text-sm" data-testid={`match-${match.id}`}>
            <div className="w-[4.9rem] flex-shrink-0 text-xs font-medium text-muted-foreground leading-5">
              {live ? <span className="text-rose-700 dark:text-rose-300 font-bold">Live</span> : off ?? format(kickoff, "EEE MMM d")}
              {over && !played && <><br />No score yet</>}
              {pending && <><br />{PENDING}</>}
              {!pending && !played && !over && !off && <><br />{match.timeTbc ? "Time TBC" : format(kickoff, "h:mm a")}</>}
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              {row(homeTeam, awayTeam, odds?.homePct)}
              {row(awayTeam, homeTeam, odds?.awayPct)}
              {!played && !live && !off && !over && odds?.drawPct != null && (
                <p className="text-xs text-muted-foreground text-right tabular-nums">Draw {odds.drawPct}%</p>
              )}
              {match.reason && <p className="text-[13px] leading-snug pt-0.5"><ReasonText reason={match.reason} /></p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
