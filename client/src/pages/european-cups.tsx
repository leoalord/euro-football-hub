import { useCachedQuery } from "@/hooks/use-cached-query";
import { COMPETITIONS, type Chance, type EuropeanCupData, type CupTie, type CupRound, type CupFavorite, type CupMatch, type CupLeaguePhase, type CupStandingRow, type DomesticCupData, type DomesticCupMatch, type DomesticCupFavorite } from "@shared/schema";
import { Link, useRoute, useLocation } from "wouter";
import { RefreshCw, Trophy, ArrowLeft, ChevronRight, Clock, Check, Swords, Crown, Minus, Globe, Flag, List, GitBranch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { hasUpdate, UpdateBody, useSiteUpdates } from "@/components/site-update";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { track } from "@/lib/analytics";
import { ChanceLabel } from "@/components/league-table";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { formatDistanceToNow, format, isToday, isTomorrow } from "date-fns";
import { useState, useRef, useEffect, useCallback } from "react";

// Competition color schemes
const COMP_THEMES: Record<string, { accent: string; accentBg: string; accentBorder: string; badge: string }> = {
  UCL: {
    accent: "text-blue-400",
    accentBg: "bg-blue-600/15",
    accentBorder: "border-blue-500/30",
    badge: "bg-blue-600/20 text-blue-300 border-blue-500/30",
  },
  UEL: {
    accent: "text-orange-400",
    accentBg: "bg-orange-600/15",
    accentBorder: "border-orange-500/30",
    badge: "bg-orange-600/20 text-orange-300 border-orange-500/30",
  },
  UECL: {
    accent: "text-green-400",
    accentBg: "bg-green-600/15",
    accentBorder: "border-green-500/30",
    badge: "bg-green-600/20 text-green-300 border-green-500/30",
  },
};

// Format match date
function seasonSubtitle(seasonLabel: string | undefined, currentRound: string): string {
  return seasonLabel ? `${seasonLabel} · ${currentRound}` : currentRound;
}

function isLeaguePhaseView(cup: EuropeanCupData): boolean {
  return cup.phase !== "knockout" && !!cup.leaguePhase;
}

function formatMatchDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (isToday(d)) return `Today ${format(d, "h:mm a")}`;
  if (isTomorrow(d)) return `Tomorrow ${format(d, "h:mm a")}`;
  return format(d, "MMM d, h:mm a");
}

function getStatusLabel(status: string): { label: string; color: string } {
  switch (status) {
    case "STATUS_FULL_TIME":
    case "STATUS_FINAL_AET":
    case "STATUS_FINAL_PEN":
      return { label: "FT", color: "text-muted-foreground" };
    case "STATUS_IN_PROGRESS":
    case "STATUS_HALFTIME":
    case "STATUS_FIRST_HALF":
    case "STATUS_SECOND_HALF":
      return { label: "LIVE", color: "text-green-400" };
    case "STATUS_SCHEDULED":
      return { label: "", color: "text-muted-foreground" };
    default:
      return { label: status.replace("STATUS_", ""), color: "text-muted-foreground" };
  }
}

// ---- Tie Card: Shows a matchup between two teams ----
// Percentages appear only when a market exists on this exact tie. A team's chance
// of winning the whole cup says nothing reliable about one tie.
function getDisplayOdds(tie: CupTie) {
  return { team1: tie.team1AdvanceOdds ?? null, team2: tie.team2AdvanceOdds ?? null };
}

function TieCard({ tie, theme }: { tie: CupTie; theme: typeof COMP_THEMES["UCL"] }) {
  const isComplete = tie.isComplete;
  const team1Won = tie.winner === tie.team1.id;
  const team2Won = tie.winner === tie.team2.id;
  const odds = getDisplayOdds(tie);

  return (
    <div className={`rounded-lg border ${isComplete ? "border-border/50" : "border-border"} bg-card overflow-hidden`}>
      {/* Team rows */}
      <div className="divide-y divide-border/50">
        {/* Team 1 */}
        <div className={`flex items-center gap-2 px-3 py-2 ${team1Won ? theme.accentBg : ""} ${!isComplete ? "" : team1Won ? "" : "opacity-50"}`}>
          <img src={tie.team1.logo} alt="" className="w-5 h-5 object-contain" loading="lazy" crossOrigin="anonymous" />
          <span className={`text-[13px] font-medium flex-1 truncate ${team1Won ? "text-foreground" : "text-foreground/80"}`}>
            {tie.team1.name}
          </span>
          {odds.team1 != null && odds.team1 > 0 && !isComplete && (
            <span className={`text-[11px] font-bold px-1 py-0 rounded border leading-tight ${
              odds.team1 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team1 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
            }`}>
              {odds.team1}%
            </span>
          )}
          {/* Aggregate goals for team1 */}
          {tie.aggregateScore && (
            <span className={`text-[13px] font-semibold tabular-nums w-4 text-center ${team1Won ? "text-foreground" : "text-muted-foreground"}`}>
              {tie.aggregateScore.split("-")[0]}
            </span>
          )}
          {team1Won && <Check className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />}
        </div>
        {/* Team 2 */}
        <div className={`flex items-center gap-2 px-3 py-2 ${team2Won ? theme.accentBg : ""} ${!isComplete ? "" : team2Won ? "" : "opacity-50"}`}>
          <img src={tie.team2.logo} alt="" className="w-5 h-5 object-contain" loading="lazy" crossOrigin="anonymous" />
          <span className={`text-[13px] font-medium flex-1 truncate ${team2Won ? "text-foreground" : "text-foreground/80"}`}>
            {tie.team2.name}
          </span>
          {odds.team2 != null && odds.team2 > 0 && !isComplete && (
            <span className={`text-[11px] font-bold px-1 py-0 rounded border leading-tight ${
              odds.team2 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team2 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
            }`}>
              {odds.team2}%
            </span>
          )}
          {tie.aggregateScore && (
            <span className={`text-[13px] font-semibold tabular-nums w-4 text-center ${team2Won ? "text-foreground" : "text-muted-foreground"}`}>
              {tie.aggregateScore.split("-")[1]}
            </span>
          )}
          {team2Won && <Check className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />}
        </div>
      </div>

      {/* Match details */}
      <div className="px-3 py-1.5 bg-muted/30 border-t border-border/50">
        {tie.matches.map((match, i) => (
          <MatchLine key={match.id} match={match} index={i} />
        ))}
        {tie.aggregateNote && (
          <p className="text-[11px] text-muted-foreground mt-0.5 italic">{tie.aggregateNote}</p>
        )}
      </div>
    </div>
  );
}

function MatchLine({ match, index }: { match: CupMatch; index: number }) {
  const status = getStatusLabel(match.status);
  const isScheduled = match.status === "STATUS_SCHEDULED";

  return (
    <div className="flex items-center gap-1.5 py-0.5 text-xs">
      <span className="text-muted-foreground w-9 flex-shrink-0">{match.leg || `Leg ${index + 1}`}</span>
      {isScheduled ? (
        <>
          <span className="text-muted-foreground flex-1">{match.homeTeam.abbreviation} vs {match.awayTeam.abbreviation}</span>
          <Clock className="w-2.5 h-2.5 text-muted-foreground" />
          <span className="text-muted-foreground">{formatMatchDate(match.date)}</span>
        </>
      ) : (
        <>
          <span className="text-foreground/80 flex-1">
            {match.homeTeam.abbreviation} {match.homeTeam.score} <Minus className="w-2 h-2 inline text-muted-foreground" /> {match.awayTeam.score} {match.awayTeam.abbreviation}
          </span>
          <span className={`${status.color} font-medium`}>{status.label}</span>
        </>
      )}
      {match.odds && !isScheduled && (
        <span className="text-muted-foreground text-[11px] ml-1">
          {match.odds.homeMoneyline}/{match.odds.drawMoneyline}/{match.odds.awayMoneyline}
        </span>
      )}
    </div>
  );
}

// ---- Round Section ----
function RoundSection({ round, theme }: { round: CupRound; theme: typeof COMP_THEMES["UCL"] }) {
  if (round.ties.length === 0) {
    return (
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-3">
          <h3 className={`text-[13px] font-medium ${theme.accent}`}>{round.name}</h3>
          <span className="text-xs text-muted-foreground italic">Upcoming</span>
        </div>
        <div className="border border-dashed border-border/40 rounded-lg px-4 py-6 text-center">
          <p className="text-[13px] text-muted-foreground">Draw not yet confirmed</p>
        </div>
      </div>
    );
  }

  const completeTies = round.ties.filter(t => t.isComplete);
  const activeTies = round.ties.filter(t => !t.isComplete);

  return (
    <div className="mb-6">
      <div className="flex items-center gap-2 mb-3">
        <h3 className={`text-[13px] font-medium ${theme.accent}`}>{round.name}</h3>
        {round.isCurrent && (
          <Badge className={`text-[11px] px-1.5 py-0 ${theme.badge}`}>Current</Badge>
        )}
        <span className="text-xs text-muted-foreground">
          {completeTies.length}/{round.ties.length} decided
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {/* Active ties first, then completed */}
        {activeTies.map((tie, i) => <TieCard key={`active-${i}`} tie={tie} theme={theme} />)}
        {completeTies.map((tie, i) => <TieCard key={`done-${i}`} tie={tie} theme={theme} />)}
      </div>
    </div>
  );
}

const kalshiNote = (shown: { chance?: Chance }[]) => (shown.some(f => f.chance?.thin) ? "via Kalshi, * low trading" : "via Kalshi");

// ---- Tournament Favorites ----
function FavoritesPanel({ favorites, theme, shortName }: { favorites: CupFavorite[]; theme: typeof COMP_THEMES["UCL"]; shortName: string }) {
  const activeFavs = favorites.filter(f => !f.isEliminated && f.chance);
  const eliminatedFavs = favorites.filter(f => f.isEliminated);

  return (
    <Card className="bg-card border-card-border overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Crown className={`w-3.5 h-3.5 ${theme.accent}`} />
          <span className="text-[13px] font-medium text-muted-foreground">Win {shortName}</span>
          <span className="text-xs text-muted-foreground ml-auto">{kalshiNote(activeFavs)}</span>
        </div>
      </div>
      <div className="divide-y divide-border/50">
        {activeFavs.map((fav, i) => (
          <div key={fav.team.id} className="flex items-center gap-2 px-4 py-2">
            <span className="text-xs text-muted-foreground tabular-nums w-4">{i + 1}</span>
            {fav.team.logo && (
              <img src={fav.team.logo} alt="" className="w-4 h-4 object-contain" loading="lazy" crossOrigin="anonymous" />
            )}
            <span className="text-[13px] font-medium text-foreground flex-1 truncate">{fav.team.name}</span>
            <div className="flex items-center gap-1.5">
              <div className={`h-1.5 rounded-full ${theme.accentBg.replace("/15", "/40")}`} style={{ width: `${Math.max(fav.chance!.pct * 1.5, 2)}px` }} />
              <span className={`text-[13px] font-semibold tabular-nums ${theme.accent}`}><ChanceLabel chance={fav.chance!} /></span>
            </div>
          </div>
        ))}
      </div>
      {eliminatedFavs.length > 0 && (
        <div className="px-4 py-2 border-t border-border bg-muted/20">
          <p className="text-xs text-muted-foreground mb-1">Eliminated</p>
          <div className="flex flex-wrap gap-2">
            {eliminatedFavs.slice(0, 6).map(fav => (
              <span key={fav.team.id} className="text-xs text-muted-foreground line-through">
                {fav.team.name}{fav.eliminatedBy ? ` (by ${fav.eliminatedBy})` : ""}
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function zoneBadgeClass(zone?: string): string {
  if (zone === "Top 8" || zone === "R16") return "bg-blue-600/20 text-blue-300 border-blue-500/30";
  if (zone === "9-24" || zone === "Playoff") return "bg-amber-600/20 text-amber-300 border-amber-500/30";
  return "bg-muted/40 text-muted-foreground border-border";
}

function LeaguePhaseMatchRow({ match }: { match: CupMatch }) {
  const isScheduled = match.status === "STATUS_SCHEDULED";
  const isLive = match.status.includes("PROGRESS") || match.status.includes("HALF");
  const status = getStatusLabel(match.status);

  return (
    <div className={`flex items-center gap-1.5 py-1.5 px-2 rounded text-[13px] ${
      isLive ? "bg-green-500/5 border border-green-500/20" : "bg-muted/10"
    }`}>
      {match.homeTeam.logo && (
        <img src={match.homeTeam.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      )}
      <span className="truncate text-foreground/80">{match.homeTeam.abbreviation || match.homeTeam.name}</span>
      <span className="text-muted-foreground mx-0.5 flex-shrink-0 tabular-nums">
        {isScheduled ? "vs" : (
          <span className="font-medium text-foreground/60">
            {match.homeTeam.score} - {match.awayTeam.score}
          </span>
        )}
      </span>
      {match.awayTeam.logo && (
        <img src={match.awayTeam.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      )}
      <span className="truncate text-foreground/80">{match.awayTeam.abbreviation || match.awayTeam.name}</span>
      <div className="flex-1" />
      {isLive ? (
        <span className="text-[11px] font-medium text-green-400">LIVE</span>
      ) : isScheduled ? (
        <span className="text-[11px] text-muted-foreground">{formatMatchDate(match.date)}</span>
      ) : (
        <span className={`text-[11px] ${status.color}`}>{status.label || "FT"}</span>
      )}
    </div>
  );
}

function LeagueTablePreview({ phase, theme, limit = 8 }: { phase: CupLeaguePhase; theme: typeof COMP_THEMES["UCL"]; limit?: number }) {
  const table = phase.tables[0];
  if (!table || table.standings.length === 0) return null;
  const rows = table.standings.slice(0, limit);
  const remaining = table.standings.length - rows.length;

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Trophy className={`w-3.5 h-3.5 ${theme.accent}`} />
        <span className="text-[13px] font-medium text-muted-foreground">{phase.label}</span>
        {phase.tables.length > 1 && (
          <span className="text-xs text-muted-foreground">{phase.tables.length} groups</span>
        )}
      </div>
      <div className="space-y-0.5">
        {rows.map((row) => (
          <StandingRow key={row.team.id || row.rank} row={row} compact />
        ))}
        {remaining > 0 && (
          <p className="text-xs text-muted-foreground text-center pt-1">+ {remaining} more</p>
        )}
      </div>
    </div>
  );
}

function StandingRow({ row, compact }: { row: CupStandingRow; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2 py-1 px-1">
      <span className="text-xs text-muted-foreground tabular-nums w-4 text-right">{row.rank}</span>
      {row.team.logo && (
        <img src={row.team.logo} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" crossOrigin="anonymous" />
      )}
      <span className={`text-xs text-foreground/80 flex-1 truncate ${compact ? "" : "text-[13px]"}`}>
        {row.team.name}
      </span>
      {!compact && (
        <>
          <span className="text-xs text-muted-foreground tabular-nums w-5 text-center">{row.gamesPlayed}</span>
          <span className="text-xs text-muted-foreground tabular-nums w-6 text-center">
            {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
          </span>
        </>
      )}
      <span className="text-xs font-semibold tabular-nums text-foreground w-5 text-right">{row.points}</span>
      {row.zone && (
        <span className={`text-[11px] font-bold px-1 rounded border leading-tight min-w-[2.75rem] text-center whitespace-nowrap ${zoneBadgeClass(row.zone)}`}>
          {row.zone}
        </span>
      )}
    </div>
  );
}

function LeaguePhaseTables({ phase, theme }: { phase: CupLeaguePhase; theme: typeof COMP_THEMES["UCL"] }) {
  return (
    <div className="space-y-4">
      {phase.tables.map((table) => (
        <Card key={table.name} className="bg-card border-card-border overflow-hidden">
          <div className="px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Trophy className={`w-3.5 h-3.5 ${theme.accent}`} />
              <span className="text-[13px] font-medium text-muted-foreground">{table.name}</span>
            </div>
            <div className="flex items-center gap-2 mt-2 text-[11px] text-muted-foreground">
              <span className="w-4" />
              <span className="flex-1">Team</span>
              <span className="w-5 text-center">GP</span>
              <span className="w-6 text-center">GD</span>
              <span className="w-5 text-right">Pts</span>
              <span className="w-10" />
            </div>
          </div>
          <div className="px-3 py-1 divide-y divide-border/40">
            {table.standings.map((row) => (
              <StandingRow key={row.team.id || row.rank} row={row} />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ---- Competition Card (overview mode) ----
function CompetitionOverview({ cup, headline }: { cup: EuropeanCupData; headline?: string }) {
  const theme = COMP_THEMES[cup.shortName] || COMP_THEMES.UCL;
  const currentRound = cup.rounds.find(r => r.isCurrent);
  const activeTies = currentRound?.ties.filter(t => !t.isComplete) || [];
  const completedTies = currentRound?.ties.filter(t => t.isComplete) || [];
  const topFavs = cup.favorites.filter(f => !f.isEliminated && f.chance).slice(0, 5);
  const showLeague = isLeaguePhaseView(cup);
  const phase = cup.leaguePhase;

  return (
    <Card className="bg-card border-card-border overflow-hidden" data-testid={`cup-card-${cup.slug}`}>
      {/* Header */}
      <Link href={`/cup/${encodeURIComponent(cup.slug)}`}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border hover:bg-accent/50 transition-colors cursor-pointer group">
          <div className="flex items-center gap-3">
            {cup.logo ? (
              <img src={cup.logo} alt={cup.name} className="w-6 h-6 object-contain" loading="lazy" crossOrigin="anonymous" />
            ) : (
              <span className="text-xl">{cup.slug === "uefa.champions" ? "⭐" : cup.slug === "uefa.europa" ? "🟠" : "🟢"}</span>
            )}
            <div>
              <h2 className="font-semibold text-[15px] text-foreground">{cup.name}</h2>
              <p className="text-[13px] text-muted-foreground">{seasonSubtitle(cup.seasonLabel, cup.currentRound)}</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
        </div>
      </Link>

      {headline && (
        <Link href={`/cup/${encodeURIComponent(cup.slug)}`} className="block px-4 py-3 border-b border-border hover:bg-accent/50">
          <p className="text-[15px] font-semibold leading-snug text-foreground">{headline}</p>
          <p className="text-[13px] text-muted-foreground mt-0.5">Read the latest update</p>
        </Link>
      )}

      {showLeague && phase && (
        <div className="px-4 py-3 border-b border-border">
          <LeagueTablePreview phase={phase} theme={theme} limit={8} />
          {phase.upcomingMatches.length > 0 && (
            <div className="mt-3">
              <div className="flex items-center gap-2 mb-2">
                <Clock className={`w-3.5 h-3.5 ${theme.accent}`} />
                <span className="text-[13px] font-medium text-muted-foreground">Upcoming</span>
              </div>
              <div className="space-y-1.5">
                {phase.upcomingMatches.slice(0, 4).map(match => (
                  <LeaguePhaseMatchRow key={match.id} match={match} />
                ))}
              </div>
            </div>
          )}
          {phase.upcomingMatches.length === 0 && phase.recentMatches.length > 0 && (
            <div className="mt-3">
              <div className="flex items-center gap-2 mb-2">
                <Check className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-[13px] font-medium text-muted-foreground">Recent</span>
              </div>
              <div className="space-y-1.5">
                {phase.recentMatches.slice(0, 4).map(match => (
                  <LeaguePhaseMatchRow key={match.id} match={match} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Current knockout matchups */}
      {!showLeague && currentRound && (
        <div className="px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 mb-2">
            <Swords className={`w-3.5 h-3.5 ${theme.accent}`} />
            <span className="text-[13px] font-medium text-muted-foreground">{currentRound.name}</span>
            <span className="text-xs text-muted-foreground ml-auto">
              {completedTies.length}/{currentRound.ties.length} decided
            </span>
          </div>
          <div className="space-y-1.5">
            {/* Show active ties first */}
            {activeTies.map((tie, i) => (
              <TieRow key={`active-${i}`} tie={tie} theme={theme} />
            ))}
            {completedTies.map((tie, i) => (
              <TieRow key={`done-${i}`} tie={tie} theme={theme} />
            ))}
          </div>
        </div>
      )}

      {/* Top favorites */}
      {topFavs.length > 0 && (
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 mb-2">
            <Crown className={`w-3.5 h-3.5 ${theme.accent}`} />
            <span className="text-[13px] font-medium text-muted-foreground">Favorites</span>
            <span className="text-xs text-muted-foreground ml-auto">{kalshiNote(topFavs)}</span>
          </div>
          <div className="space-y-1">
            {topFavs.map((fav, i) => (
              <div key={fav.team.id} className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums w-3">{i + 1}</span>
                {fav.team.logo && (
                  <img src={fav.team.logo} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" crossOrigin="anonymous" />
                )}
                <span className="text-xs text-foreground/80 flex-1 truncate">{fav.team.name}</span>
                <span className={`text-xs font-semibold tabular-nums ${theme.accent}`}><ChanceLabel chance={fav.chance!} /></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

// Compact tie row for overview
function TieRow({ tie, theme }: { tie: CupTie; theme: typeof COMP_THEMES["UCL"] }) {
  const team1Won = tie.winner === tie.team1.id;
  const team2Won = tie.winner === tie.team2.id;
  const isLive = tie.matches.some(m => m.status.includes("PROGRESS") || m.status.includes("HALF"));

  // Find next scheduled match for upcoming info
  const nextMatch = tie.matches.find(m => m.status === "STATUS_SCHEDULED");

  return (
    <div className={`flex items-center gap-1.5 py-1.5 px-2 rounded text-[13px] ${tie.isComplete ? "bg-muted/20" : isLive ? "bg-green-500/5 border border-green-500/20" : "bg-muted/10"}`}>
      {/* Team 1 */}
      <img src={tie.team1.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      <span className={`truncate ${team1Won ? "font-semibold text-foreground" : tie.isComplete && !team1Won ? "text-muted-foreground line-through" : "text-foreground/80"}`}>
        {tie.team1.abbreviation}
      </span>
      {(() => { const odds = getDisplayOdds(tie); return odds.team1 != null && odds.team1 > 0 && !tie.isComplete ? (
        <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
          odds.team1 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team1 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
        }`}>{odds.team1}%</span>
      ) : null; })()}

      {/* Score / VS */}
      <span className="text-muted-foreground mx-0.5 flex-shrink-0">
        {tie.aggregateScore ? (
          <span className="tabular-nums font-medium text-foreground/60">{tie.aggregateScore}</span>
        ) : (
          "vs"
        )}
      </span>

      {/* Team 2 */}
      <img src={tie.team2.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      <span className={`truncate ${team2Won ? "font-semibold text-foreground" : tie.isComplete && !team2Won ? "text-muted-foreground line-through" : "text-foreground/80"}`}>
        {tie.team2.abbreviation}
      </span>
      {(() => { const odds = getDisplayOdds(tie); return odds.team2 != null && odds.team2 > 0 && !tie.isComplete ? (
        <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
          odds.team2 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team2 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
        }`}>{odds.team2}%</span>
      ) : null; })()}

      <div className="flex-1" />

      {/* Status */}
      {tie.isComplete ? (
        <Check className="w-3 h-3 text-green-500/60 flex-shrink-0" />
      ) : isLive ? (
        <span className="text-[11px] font-medium text-green-400">LIVE</span>
      ) : nextMatch ? (
        <span className="text-[11px] text-muted-foreground">{formatMatchDate(nextMatch.date)}</span>
      ) : null}
    </div>
  );
}

// ---- Bracket Tie Card (compact for bracket view) ----
function BracketTieCard({ tie, theme, isCompact }: { tie: CupTie; theme: typeof COMP_THEMES["UCL"]; isCompact?: boolean }) {
  const team1Won = tie.winner === tie.team1.id;
  const team2Won = tie.winner === tie.team2.id;
  const odds = getDisplayOdds(tie);

  return (
    <div className={`rounded-md border bg-card overflow-hidden ${
      tie.isComplete ? "border-border/40" : "border-border"
    }`} style={{ minWidth: isCompact ? 160 : 180 }}>
      {/* Team 1 */}
      <div className={`flex items-center gap-1.5 px-2 py-1.5 ${
        team1Won ? theme.accentBg : ""
      } ${!tie.isComplete ? "" : team1Won ? "" : "opacity-40"}`}>
        <img src={tie.team1.logo} alt="" className="w-4 h-4 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
        <span className={`text-xs font-medium flex-1 truncate ${
          team1Won ? "text-foreground" : "text-foreground/80"
        }`}>{tie.team1.abbreviation}</span>
        {odds.team1 != null && odds.team1 > 0 && !tie.isComplete && (
          <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
            odds.team1 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team1 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
          }`}>{odds.team1}%</span>
        )}
        {tie.aggregateScore && (
          <span className={`text-xs font-semibold tabular-nums w-3 text-center ${
            team1Won ? "text-foreground" : "text-muted-foreground"
          }`}>{tie.aggregateScore.split("-")[0]}</span>
        )}
        {team1Won && <Check className="w-3 h-3 text-green-400 flex-shrink-0" />}
      </div>
      {/* Divider */}
      <div className="border-t border-border/30" />
      {/* Team 2 */}
      <div className={`flex items-center gap-1.5 px-2 py-1.5 ${
        team2Won ? theme.accentBg : ""
      } ${!tie.isComplete ? "" : team2Won ? "" : "opacity-40"}`}>
        <img src={tie.team2.logo} alt="" className="w-4 h-4 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
        <span className={`text-xs font-medium flex-1 truncate ${
          team2Won ? "text-foreground" : "text-foreground/80"
        }`}>{tie.team2.abbreviation}</span>
        {odds.team2 != null && odds.team2 > 0 && !tie.isComplete && (
          <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
            odds.team2 >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" : odds.team2 <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" : theme.badge
          }`}>{odds.team2}%</span>
        )}
        {tie.aggregateScore && (
          <span className={`text-xs font-semibold tabular-nums w-3 text-center ${
            team2Won ? "text-foreground" : "text-muted-foreground"
          }`}>{tie.aggregateScore.split("-")[1]}</span>
        )}
        {team2Won && <Check className="w-3 h-3 text-green-400 flex-shrink-0" />}
      </div>
    </div>
  );
}

// ---- Empty bracket slot (TBD) ----
function BracketTBDSlot() {
  return (
    <div className="rounded-md border border-dashed border-border/30 bg-card/30 overflow-hidden" style={{ minWidth: 160 }}>
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <div className="w-4 h-4 rounded-full bg-muted/30 flex-shrink-0" />
        <span className="text-xs text-muted-foreground italic">TBD</span>
      </div>
      <div className="border-t border-border/20" />
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <div className="w-4 h-4 rounded-full bg-muted/30 flex-shrink-0" />
        <span className="text-xs text-muted-foreground italic">TBD</span>
      </div>
    </div>
  );
}

// ---- Bracket View (horizontal tournament tree) ----
function BracketView({ cup, theme }: { cup: EuropeanCupData; theme: typeof COMP_THEMES["UCL"] }) {
  const bracketRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [svgSize, setSvgSize] = useState({ width: 0, height: 0 });
  const [connectors, setConnectors] = useState<{ x1: number; y1: number; x2: number; y2: number; won: boolean }[]>([]);

  const roundOrder = ["Knockout Playoff", "Round of 16", "Quarter-finals", "Semi-finals", "Final"];
  const orderedRounds = roundOrder
    .map(name => cup.rounds.find(r => r.name === name))
    .filter(Boolean) as CupRound[];

  const expectedTieCount: Record<string, number> = {
    "Knockout Playoff": 8,
    "Round of 16": 8,
    "Quarter-finals": 4,
    "Semi-finals": 2,
    "Final": 1,
  };

  // Calculate connector lines based on DOM positions
  const calcConnectors = useCallback(() => {
    if (!bracketRef.current) return;
    const container = bracketRef.current;
    const containerRect = container.getBoundingClientRect();
    const sl = container.scrollLeft;
    const st = container.scrollTop;

    // Set SVG size to the full scrollable content
    setSvgSize({ width: container.scrollWidth, height: container.scrollHeight });

    const newConnectors: typeof connectors = [];
    const columns = container.querySelectorAll('[data-bracket-round]');

    for (let colIdx = 0; colIdx < columns.length - 1; colIdx++) {
      const currentCells = columns[colIdx].querySelectorAll('[data-bracket-tie]');
      const nextCells = columns[colIdx + 1].querySelectorAll('[data-bracket-tie]');
      const roundName = columns[colIdx].getAttribute('data-bracket-round') || '';
      const round = orderedRounds.find(r => r.name === roundName);

      for (let j = 0; j < currentCells.length; j += 2) {
        const nextIdx = Math.floor(j / 2);
        if (nextIdx >= nextCells.length) break;

        const topEl = currentCells[j];
        const bottomEl = currentCells[j + 1];
        const targetEl = nextCells[nextIdx];
        if (!topEl || !targetEl) continue;

        const topRect = topEl.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();

        // Convert from viewport coords to container-scroll coords
        const ox = containerRect.left - sl;
        const oy = containerRect.top - st;

        const x1Top = topRect.right - ox;
        const y1Top = topRect.top + topRect.height / 2 - oy;
        const x2 = targetRect.left - ox;
        const y2 = targetRect.top + targetRect.height / 2 - oy;

        const topWon = !!(round?.ties[j]?.winner);
        newConnectors.push({ x1: x1Top, y1: y1Top, x2, y2, won: topWon });

        if (bottomEl) {
          const bottomRect = bottomEl.getBoundingClientRect();
          const x1Bot = bottomRect.right - ox;
          const y1Bot = bottomRect.top + bottomRect.height / 2 - oy;
          const bottomWon = !!(round?.ties[j + 1]?.winner);
          newConnectors.push({ x1: x1Bot, y1: y1Bot, x2, y2, won: bottomWon });
        }
      }
    }
    setConnectors(newConnectors);
  }, [orderedRounds]);

  useEffect(() => {
    const timer = setTimeout(calcConnectors, 150);
    window.addEventListener('resize', calcConnectors);
    return () => { clearTimeout(timer); window.removeEventListener('resize', calcConnectors); };
  }, [calcConnectors, cup]);

  if (orderedRounds.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-[13px] text-muted-foreground">No bracket data available yet</p>
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Desktop bracket (horizontal scroll) */}
      <div
        ref={bracketRef}
        className="hidden md:flex gap-0 overflow-x-auto pb-4 relative"
        style={{ minHeight: 400 }}
        onScroll={calcConnectors}
      >
        {/* SVG connector layer — sized to scroll content */}
        <svg
          ref={svgRef}
          className="absolute top-0 left-0 pointer-events-none"
          style={{ width: svgSize.width || '100%', height: svgSize.height || '100%', zIndex: 0 }}
        >
          {connectors.map((c, i) => {
            const midX = (c.x1 + c.x2) / 2;
            return (
              <path
                key={i}
                d={`M${c.x1},${c.y1} C${midX},${c.y1} ${midX},${c.y2} ${c.x2},${c.y2}`}
                fill="none"
                stroke={c.won ? "rgba(74,222,128,0.4)" : "rgba(148,163,184,0.25)"}
                strokeWidth={c.won ? 2 : 1.5}
                strokeDasharray={c.won ? "none" : "4 3"}
              />
            );
          })}
        </svg>

        {orderedRounds.map((round, roundIdx) => {
          const expected = expectedTieCount[round.name] || round.ties.length || 1;
          const tiesWithPlaceholders = round.ties.length > 0 ? round.ties : Array.from({ length: expected }, () => null);
          // Vertical spacing grows with each round to vertically center ties
          const spacingMultiplier = Math.pow(2, roundIdx);

          return (
            <div
              key={round.name}
              data-bracket-round={round.name}
              className="flex flex-col items-center flex-shrink-0 relative z-10"
              style={{ minWidth: 210, paddingLeft: roundIdx === 0 ? 0 : 24, paddingRight: 24 }}
            >
              {/* Round header */}
              <div className="mb-3 text-center">
                <h4 className={`text-xs font-medium ${theme.accent}`}>{round.name}</h4>
                {round.isCurrent && (
                  <Badge className={`text-[11px] px-1 py-0 mt-0.5 ${theme.badge}`}>Current</Badge>
                )}
              </div>
              {/* Ties */}
              <div className="flex flex-col justify-around flex-1 w-full" style={{ gap: `${Math.max(8, 8 * spacingMultiplier)}px` }}>
                {tiesWithPlaceholders.map((tie, tieIdx) => (
                  <div key={tieIdx} data-bracket-tie={tieIdx} className="flex items-center justify-center">
                    {tie ? (
                      <BracketTieCard tie={tie} theme={theme} />
                    ) : (
                      <BracketTBDSlot />
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile bracket (vertical stacked) */}
      <div className="md:hidden space-y-4">
        {orderedRounds.map((round) => {
          if (round.ties.length === 0) {
            return (
              <div key={round.name} className="mb-4">
                <div className="flex items-center gap-2 mb-2">
                  <h4 className={`text-[13px] font-medium ${theme.accent}`}>{round.name}</h4>
                  {round.isCurrent && <Badge className={`text-[11px] px-1 py-0 ${theme.badge}`}>Current</Badge>}
                </div>
                <div className="border border-dashed border-border/30 rounded-lg px-4 py-4 text-center">
                  <p className="text-xs text-muted-foreground">Draw not yet confirmed</p>
                </div>
              </div>
            );
          }
          return (
            <div key={round.name} className="mb-4">
              <div className="flex items-center gap-2 mb-2">
                <h4 className={`text-[13px] font-medium ${theme.accent}`}>{round.name}</h4>
                {round.isCurrent && <Badge className={`text-[11px] px-1 py-0 ${theme.badge}`}>Current</Badge>}
                <span className="text-xs text-muted-foreground">
                  {round.ties.filter(t => t.isComplete).length}/{round.ties.length} decided
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {round.ties.map((tie, i) => (
                  <BracketTieCard key={i} tie={tie} theme={theme} isCompact />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---- Competition Detail Page ----
function CompetitionDetail({ cup }: { cup: EuropeanCupData }) {
  const theme = COMP_THEMES[cup.shortName] || COMP_THEMES.UCL;
  const [viewMode, setViewMode] = useState<"list" | "bracket">("list");
  const showLeague = isLeaguePhaseView(cup);
  const phase = cup.leaguePhase;

  if (showLeague && phase) {
    return (
      <div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            {phase.tables.length > 0 ? (
              <LeaguePhaseTables phase={phase} theme={theme} />
            ) : (
              <Card className="bg-card border-card-border px-4 py-6 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {phase.label} table will appear after matchday 1
                </p>
              </Card>
            )}
            {phase.upcomingMatches.length > 0 && (
              <Card className="bg-card border-card-border overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <div className="flex items-center gap-2">
                    <Clock className={`w-3.5 h-3.5 ${theme.accent}`} />
                    <span className="text-[13px] font-medium text-muted-foreground">Upcoming</span>
                  </div>
                </div>
                <div className="px-3 py-2 space-y-1.5">
                  {phase.upcomingMatches.map(match => (
                    <LeaguePhaseMatchRow key={match.id} match={match} />
                  ))}
                </div>
              </Card>
            )}
            {phase.recentMatches.length > 0 && (
              <Card className="bg-card border-card-border overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <div className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-muted-foreground" />
                    <span className="text-[13px] font-medium text-muted-foreground">Recent Results</span>
                  </div>
                </div>
                <div className="px-3 py-2 space-y-1.5">
                  {phase.recentMatches.map(match => (
                    <LeaguePhaseMatchRow key={match.id} match={match} />
                  ))}
                </div>
              </Card>
            )}
          </div>
          <div>
            <FavoritesPanel favorites={cup.favorites} theme={theme} shortName={cup.shortName} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* View toggle */}
      <div className="flex items-center gap-2 mb-4">
        <div className="inline-flex items-center rounded-md border border-border bg-muted/30 p-0.5">
          <button
            onClick={() => setViewMode("list")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-[13px] font-medium transition-colors ${
              viewMode === "list" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
            data-testid="view-toggle-list"
          >
            <List className="w-3.5 h-3.5" />
            Rounds
          </button>
          <button
            onClick={() => setViewMode("bracket")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-[13px] font-medium transition-colors ${
              viewMode === "bracket" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
            data-testid="view-toggle-bracket"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Bracket
          </button>
        </div>
      </div>

      {viewMode === "bracket" ? (
        <div className="space-y-4">
          <BracketView cup={cup} theme={theme} />
          {/* Favorites panel below bracket */}
          <FavoritesPanel favorites={cup.favorites} theme={theme} shortName={cup.shortName} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left: Rounds list */}
          <div className="lg:col-span-2">
            {cup.rounds.length === 0 && (
              <div className="border border-dashed border-border/40 rounded-lg px-4 py-8 text-center mb-6">
                <p className="text-[13px] text-muted-foreground">Knockout bracket has not started yet</p>
              </div>
            )}
            {cup.rounds.map((round) => (
              <RoundSection key={round.name} round={round} theme={theme} />
            ))}
          </div>

          {/* Right: Tournament Favorites */}
          <div>
            <FavoritesPanel favorites={cup.favorites} theme={theme} shortName={cup.shortName} />
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Domestic Cup Detail Page ----
function DomesticCupDetail({ cup }: { cup: DomesticCupData }) {
  const activeFavs = cup.favorites?.filter(f => !f.isEliminated && f.chance) || [];
  const eliminatedFavs = cup.favorites?.filter(f => f.isEliminated) || [];

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <img src={cup.logo} alt={cup.name} className="w-10 h-10 object-contain" loading="lazy" crossOrigin="anonymous" />
        <div>
          <h2 className="text-lg font-bold text-foreground">{cup.name}</h2>
          <p className="text-[13px] text-muted-foreground">{seasonSubtitle(cup.seasonLabel, cup.currentRound)} {cup.countryFlag}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Matches */}
        <div className="lg:col-span-2 space-y-6">
          {/* Upcoming Matches */}
          {cup.upcomingMatches.length > 0 && (
            <Card className="bg-card border-card-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[13px] font-medium text-muted-foreground">Upcoming — {cup.currentRound}</span>
                  {cup.upcomingMatches.some(m => m.odds?.homePct != null) && (
                    <span className="text-xs text-muted-foreground ml-auto">win chance in 90 minutes, via DraftKings</span>
                  )}
                </div>
              </div>
              <div className="divide-y divide-border/30">
                {cup.upcomingMatches.map(match => (
                  <div key={match.id} className="px-4 py-3">
                    <DomesticMatchDetailRow match={match} />
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Recent Results */}
          {cup.recentResults.length > 0 && (
            <Card className="bg-card border-card-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-[13px] font-medium text-muted-foreground">Recent Results</span>
                </div>
              </div>
              <div className="divide-y divide-border/30">
                {cup.recentResults.map(match => (
                  <div key={match.id} className="px-4 py-3">
                    <DomesticMatchDetailRow match={match} />
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right: Tournament Winner Odds */}
        <div className="space-y-4">
          {activeFavs.length > 0 && (
            <Card className="bg-card border-card-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[13px] font-medium text-muted-foreground">Win {cup.shortName}</span>
                  <span className="text-xs text-muted-foreground ml-auto">{kalshiNote(activeFavs)}</span>
                </div>
              </div>
              <div className="divide-y divide-border/50">
                {activeFavs.map((fav, i) => (
                  <div key={fav.teamName} className="flex items-center gap-2 px-4 py-2">
                    <span className="text-xs text-muted-foreground tabular-nums w-4">{i + 1}</span>
                    {fav.teamLogo && (
                      <img src={fav.teamLogo} alt="" className="w-4 h-4 object-contain" loading="lazy" crossOrigin="anonymous" />
                    )}
                    <span className="text-[13px] font-medium text-foreground flex-1 truncate">{fav.teamName}</span>
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 rounded-full bg-amber-500/30" style={{ width: `${Math.max(fav.chance!.pct * 1.5, 2)}px` }} />
                      <span className="text-[13px] font-semibold tabular-nums text-amber-400"><ChanceLabel chance={fav.chance!} /></span>
                    </div>
                  </div>
                ))}
              </div>
              {eliminatedFavs.length > 0 && (
                <div className="px-4 py-2 border-t border-border bg-muted/20">
                  <p className="text-xs text-muted-foreground mb-1">Eliminated</p>
                  <div className="flex flex-wrap gap-2">
                    {eliminatedFavs.map(fav => (
                      <span key={fav.teamName} className="text-xs text-muted-foreground line-through">
                        {fav.teamName}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* Match info */}
          <Card className="bg-card border-card-border overflow-hidden">
            <div className="px-4 py-3">
              <p className="text-xs text-muted-foreground">Total matches shown: {cup.recentResults.length + cup.upcomingMatches.length}</p>
              {cup.lastUpdated && (
                <p className="text-xs text-muted-foreground mt-1">
                  Fixtures read {formatDistanceToNow(new Date(cup.lastUpdated), { addSuffix: true })}
                </p>
              )}
              {cup.upcomingMatches.some(m => m.odds?.homePct != null) && (
                <p className="text-xs text-muted-foreground mt-1 italic">
                  Match percentages come from DraftKings prices with the bookmaker margin removed. They cover 90 minutes, so the two sides plus the draw make 100%.
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

// Expanded match row for detail view
function DomesticMatchDetailRow({ match }: { match: DomesticCupMatch }) {
  const isScheduled = match.status === "STATUS_SCHEDULED";
  const isLive = match.status.includes("PROGRESS") || match.status.includes("HALF");
  const isPenalties = match.statusText.toLowerCase().includes("penalties");
  const hasOdds = match.odds?.homePct != null && match.odds?.awayPct != null;

  return (
    <div className="flex items-center gap-3">
      {/* Home team */}
      <div className="flex items-center gap-2 flex-1 min-w-0 justify-end">
        <span className={`text-[15px] truncate text-right ${
          match.homeTeam.winner ? "font-semibold text-foreground" :
          !isScheduled && !match.homeTeam.winner ? "text-muted-foreground" : "text-foreground/80"
        }`}>
          {match.homeTeam.name}
        </span>
        {hasOdds && isScheduled && match.odds!.homePct! > 0 && (
          <span className={`text-[11px] font-bold px-1 py-0.5 rounded border leading-tight flex-shrink-0 ${
            match.odds!.homePct! >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" :
            match.odds!.homePct! <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" :
            "bg-amber-600/20 text-amber-300 border-amber-500/30"
          }`}>{match.odds!.homePct}%</span>
        )}
        {match.homeTeam.logo && (
          <img src={match.homeTeam.logo} alt="" className="w-6 h-6 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
        )}
      </div>

      {/* Score / Date */}
      <div className="flex flex-col items-center flex-shrink-0 w-24 whitespace-nowrap">
        {isScheduled ? (
          <>
            <span className="text-[13px] text-muted-foreground">vs</span>
            <span className="text-[11px] text-muted-foreground">{formatMatchDate(match.date)}</span>
          </>
        ) : (
          <>
            <span className="text-[15px] font-bold text-foreground tabular-nums">
              {match.homeTeam.score} - {match.awayTeam.score}
            </span>
            {isPenalties && match.homeTeam.penaltyScore != null && (
              <span className="text-[11px] text-muted-foreground">({match.homeTeam.penaltyScore} - {match.awayTeam.penaltyScore} pens)</span>
            )}
            <span className={`text-[11px] ${
              isLive ? "text-green-400 font-medium" : "text-muted-foreground"
            }`}>{isLive ? "LIVE" : isPenalties ? "FT (pens)" : "FT"}</span>
          </>
        )}
      </div>

      {/* Away team */}
      <div className="flex items-center gap-2 flex-1 min-w-0">
        {match.awayTeam.logo && (
          <img src={match.awayTeam.logo} alt="" className="w-6 h-6 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
        )}
        {hasOdds && isScheduled && match.odds!.awayPct! > 0 && (
          <span className={`text-[11px] font-bold px-1 py-0.5 rounded border leading-tight flex-shrink-0 ${
            match.odds!.awayPct! >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" :
            match.odds!.awayPct! <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" :
            "bg-amber-600/20 text-amber-300 border-amber-500/30"
          }`}>{match.odds!.awayPct}%</span>
        )}
        <span className={`text-[15px] truncate ${
          match.awayTeam.winner ? "font-semibold text-foreground" :
          !isScheduled && !match.awayTeam.winner ? "text-muted-foreground" : "text-foreground/80"
        }`}>
          {match.awayTeam.name}
        </span>
      </div>

      {/* Note (e.g. "Round of 16") */}
      {match.note && (
        <span className="text-[11px] text-muted-foreground flex-shrink-0 hidden sm:block">{match.note}</span>
      )}
    </div>
  );
}

// ---- Skeleton ----
function CupCardSkeleton() {
  return (
    <Card className="bg-card border-card-border overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <div className="flex items-center gap-3">
          <Skeleton className="w-6 h-6 rounded" />
          <div>
            <Skeleton className="w-28 h-4 mb-1" />
            <Skeleton className="w-16 h-3" />
          </div>
        </div>
      </div>
      {[...Array(4)].map((_, i) => (
        <div key={i} className="px-4 py-2 border-b border-border/50">
          <Skeleton className="w-full h-6" />
        </div>
      ))}
    </Card>
  );
}

// ---- Domestic Cup Card ----
function DomesticCupCard({ cup }: { cup: DomesticCupData }) {
  const allMatches = [...cup.recentResults, ...cup.upcomingMatches];

  return (
    <Card className="bg-card border-card-border overflow-hidden hover:border-amber-500/30 transition-colors" data-testid={`cup-card-${cup.slug}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border hover:bg-accent/50 transition-colors group">
        <div className="flex items-center gap-3">
          <img src={cup.logo} alt={cup.name} className="w-6 h-6 object-contain" loading="lazy" crossOrigin="anonymous" />
          <div>
            <h2 className="font-semibold text-[15px] text-foreground">{cup.name}</h2>
            <p className="text-[13px] text-muted-foreground">{seasonSubtitle(cup.seasonLabel, cup.currentRound)} {cup.countryFlag}</p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
      </div>

      {/* Upcoming matches */}
      {cup.upcomingMatches.length > 0 && (
        <div className="px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[13px] font-medium text-muted-foreground">Upcoming</span>
          </div>
          <div className="space-y-1.5">
            {cup.upcomingMatches.map(match => (
              <DomesticMatchRow key={match.id} match={match} />
            ))}
          </div>
        </div>
      )}

      {/* Recent results */}
      {cup.recentResults.length > 0 && (
        <div className={`px-4 py-3 ${cup.favorites && cup.favorites.length > 0 ? 'border-b border-border' : ''}`}>
          <div className="flex items-center gap-2 mb-2">
            <Check className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-[13px] font-medium text-muted-foreground">Recent Results</span>
          </div>
          <div className="space-y-1.5">
            {cup.recentResults.slice(0, 4).map(match => (
              <DomesticMatchRow key={match.id} match={match} />
            ))}
            {cup.recentResults.length > 4 && (
              <p className="text-xs text-muted-foreground text-center">+ {cup.recentResults.length - 4} more</p>
            )}
          </div>
        </div>
      )}

      {/* Tournament winner odds */}
      {cup.favorites && cup.favorites.length > 0 && (
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 mb-2">
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[13px] font-medium text-muted-foreground">Win {cup.shortName}</span>
            <span className="text-xs text-muted-foreground ml-auto">{kalshiNote(cup.favorites.filter(f => !f.isEliminated && f.chance).slice(0, 5))}</span>
          </div>
          <div className="space-y-1">
            {cup.favorites.filter(f => !f.isEliminated && f.chance).slice(0, 5).map((fav, i) => (
              <div key={fav.teamName} className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums w-3">{i + 1}</span>
                {fav.teamLogo && (
                  <img src={fav.teamLogo} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" crossOrigin="anonymous" />
                )}
                <span className="text-xs text-foreground/80 flex-1 truncate">{fav.teamName}</span>
                <span className="text-xs font-semibold tabular-nums text-amber-400"><ChanceLabel chance={fav.chance!} /></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {allMatches.length === 0 && !cup.favorites?.length && (
        <div className="px-4 py-6 text-center">
          <p className="text-[13px] text-muted-foreground">No current matches</p>
        </div>
      )}
    </Card>
  );
}

// Domestic cup match row — shows match odds when available
function DomesticMatchRow({ match }: { match: DomesticCupMatch }) {
  const isScheduled = match.status === "STATUS_SCHEDULED";
  const isLive = match.status.includes("PROGRESS") || match.status.includes("HALF");
  const isPenalties = match.statusText.toLowerCase().includes("penalties");
  const hasOdds = isScheduled && match.odds?.homePct != null && match.odds?.awayPct != null;

  return (
    <div className={`flex items-center gap-1.5 py-1.5 px-2 rounded text-[13px] ${
      isLive ? "bg-green-500/5 border border-green-500/20" : "bg-muted/10"
    }`}>
      {/* Home team */}
      {match.homeTeam.logo && (
        <img src={match.homeTeam.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      )}
      <span className={`truncate ${
        match.homeTeam.winner ? "font-semibold text-foreground" : 
        !isScheduled && !match.homeTeam.winner ? "text-muted-foreground" : "text-foreground/80"
      }`}>
        {match.homeTeam.name}
      </span>
      {hasOdds && match.odds!.homePct! > 0 && (
        <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
          match.odds!.homePct! >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" :
          match.odds!.homePct! <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" :
          "bg-amber-600/20 text-amber-300 border-amber-500/30"
        }`}>{match.odds!.homePct}%</span>
      )}

      {/* Score / VS */}
      <span className="text-muted-foreground mx-0.5 flex-shrink-0 tabular-nums">
        {isScheduled ? "vs" : (
          <span className="font-medium text-foreground/60">
            {match.homeTeam.score} - {match.awayTeam.score}
          </span>
        )}
      </span>

      {/* Away team */}
      {match.awayTeam.logo && (
        <img src={match.awayTeam.logo} alt="" className="w-3.5 h-3.5 object-contain flex-shrink-0" loading="lazy" crossOrigin="anonymous" />
      )}
      <span className={`truncate ${
        match.awayTeam.winner ? "font-semibold text-foreground" : 
        !isScheduled && !match.awayTeam.winner ? "text-muted-foreground" : "text-foreground/80"
      }`}>
        {match.awayTeam.name}
      </span>
      {hasOdds && match.odds!.awayPct! > 0 && (
        <span className={`text-[11px] font-bold px-0.5 rounded border leading-tight ${
          match.odds!.awayPct! >= 60 ? "bg-green-600/20 text-green-300 border-green-500/30" :
          match.odds!.awayPct! <= 30 ? "bg-red-600/15 text-red-300 border-red-500/30" :
          "bg-amber-600/20 text-amber-300 border-amber-500/30"
        }`}>{match.odds!.awayPct}%</span>
      )}

      <div className="flex-1" />

      {/* Status */}
      {isLive ? (
        <span className="text-[11px] font-medium text-green-400">LIVE</span>
      ) : isScheduled ? (
        <span className="text-[11px] text-muted-foreground">{formatMatchDate(match.date)}</span>
      ) : isPenalties ? (
        <span className="text-[11px] text-muted-foreground">Pens</span>
      ) : (
        <span className="text-[11px] text-muted-foreground">FT</span>
      )}
    </div>
  );
}

// ---- Main Page ----
export default function EuropeanCups() {
  const { refetchInterval } = useAutoRefresh();
  const [, navigate] = useLocation();
  const [routeMatch, routeParams] = useRoute("/cup/:slug");
  const selectedCup = routeMatch ? decodeURIComponent(routeParams!.slug) : null;

  const { data: cups, error, isFetching } = useCachedQuery<EuropeanCupData[]>({
    queryKey: ["/api/european-cups"],
    refetchInterval,
    staleTime: 60_000,
  });

  const { data: domesticCups } = useCachedQuery<DomesticCupData[]>({
    queryKey: ["/api/domestic-cups"],
    refetchInterval,
    staleTime: 60_000,
  });

  const updates = useSiteUpdates();
  const activeCup = selectedCup ? cups?.find(c => c.slug === selectedCup) : null;
  const activeDomesticCup = selectedCup ? domesticCups?.find(c => c.slug === selectedCup) : null;
  const cupName = selectedCup ? COMPETITIONS[selectedCup]?.name : undefined;
  useEffect(() => {
    if (cupName) track("cup-page", { cup: cupName });
  }, [cupName]);
  const readTimes = [...(cups || []), ...(domesticCups || [])].map(c => Date.parse(c.lastUpdated));
  const oldestRead = readTimes.length > 0 ? Math.min(...readTimes) : 0;

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader active="cups" status={oldestRead > 0 ? `Fixtures read ${formatDistanceToNow(oldestRead, { addSuffix: true })}` : undefined} />

      <main className="max-w-7xl mx-auto px-4 py-6">
        {error && !cups && (
          <div className="text-center py-12">
            <p className="text-destructive text-[15px]">Failed to load data. Retrying...</p>
          </div>
        )}

        {/* Detail view — European cup */}
        {activeCup ? (
          <div>
            <button
              onClick={() => navigate("/cups")}
              className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground mb-4 transition-colors"
              data-testid="back-to-cups"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to all competitions
            </button>
            <div className="flex items-center gap-3 mb-6">
              {activeCup.logo ? (
                <img src={activeCup.logo} alt={activeCup.name} className="w-8 h-8 object-contain" loading="lazy" crossOrigin="anonymous" />
              ) : (
                <span className="text-2xl">{activeCup.slug === "uefa.champions" ? "⭐" : activeCup.slug === "uefa.europa" ? "🟠" : "🟢"}</span>
              )}
              <div>
                <h2 className="text-lg font-bold text-foreground">{activeCup.name}</h2>
                <p className="text-[13px] text-muted-foreground">{seasonSubtitle(activeCup.seasonLabel, activeCup.currentRound)}</p>
              </div>
            </div>
            {hasUpdate(updates, activeCup.slug) && (
              <section className="max-w-5xl mx-auto mb-6">
                <h3 className="text-[15px] font-semibold text-foreground mb-2.5">Latest update</h3>
                <UpdateBody data={updates} scope={activeCup.slug} />
              </section>
            )}
            <CompetitionDetail cup={activeCup} />
          </div>
        ) : activeDomesticCup ? (
          <div>
            <button
              onClick={() => navigate("/cups")}
              className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground mb-4 transition-colors"
              data-testid="back-to-cups"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to all competitions
            </button>
            <DomesticCupDetail cup={activeDomesticCup} />
          </div>
        ) : (
          <div className="space-y-8">
            {/* European Cups Section */}
            <section>
              <div className="flex items-center gap-2 mb-4">
                <Globe className="w-4 h-4 text-blue-400" />
                <h2 className="font-display text-2xl font-semibold leading-none text-foreground">European cups</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {!cups
                  ? [...Array(3)].map((_, i) => <CupCardSkeleton key={i} />)
                  : cups.map(cup => (
                      <CompetitionOverview key={cup.slug} cup={cup} headline={updates?.updates[cup.slug]?.headline} />
                    ))
                }
              </div>
            </section>

            {/* Domestic Cups Section */}
            <section>
              <div className="flex items-center gap-2 mb-4">
                <Trophy className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-2xl font-semibold leading-none text-foreground">Domestic cups</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {!domesticCups
                  ? [...Array(5)].map((_, i) => <CupCardSkeleton key={i} />)
                  : domesticCups.map(cup => (
                      <Link key={cup.slug} href={`/cup/${encodeURIComponent(cup.slug)}`}>
                        <div className="cursor-pointer">
                          <DomesticCupCard cup={cup} />
                        </div>
                      </Link>
                    ))
                }
              </div>
            </section>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
