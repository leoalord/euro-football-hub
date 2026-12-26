/** What moved in a table since a saved day about a week ago. No I/O here. */
import type { Chance, ChanceMove, StandingEntry, TableChanges, TeamChange } from "@shared/schema";

const DAY = 24 * 60 * 60 * 1000;
const TARGET_DAYS = 7;
/** Older than this isn't "recent", so nothing is shown. */
export const MAX_DAYS = 14;
/** Prices drift by a point or two with no news behind it. */
const MIN_MOVE = 3;
/** Few trades or a wide gap between buyers and sellers: small moves mean nothing. */
const MIN_THIN_MOVE = 10;

export interface SavedRow {
  day: string; // 2026-12-26, UTC
  teamId: string;
  rank: number;
  points: number;
  gamesPlayed: number;
  titlePct: number | null;
  titleLabel: string | null;
  relegationPct: number | null;
  relegationLabel: string | null;
  oddsReadAt?: Date | string | null;
}

const daysBetween = (from: string, now: Date) =>
  Math.round((Date.parse(now.toISOString().slice(0, 10)) - Date.parse(from)) / DAY);

/** The saved day closest to a week ago, never today. While history is short, that is the oldest one. */
export function baselineDay(rows: SavedRow[], now: Date): string | undefined {
  const days = Array.from(new Set(rows.map(r => r.day))).filter(d => {
    const age = daysBetween(d, now);
    return age >= 1 && age <= MAX_DAYS;
  });
  const distance = (d: string) => Math.abs(daysBetween(d, now) - TARGET_DAYS);
  return days.sort((a, b) => distance(a) - distance(b) || a.localeCompare(b))[0];
}

/**
 * The values a saved chance could have stood for. "<4%" can be a price of 0.6% or a ceiling
 * with no price under it, and the row doesn't say which, so it covers everything below 4.
 */
function range(pct: number, label: string | null): [number, number] {
  const below = label?.match(/^<(\d+)%$/);
  return below ? [0, Number(below[1])] : [pct, pct];
}

export function chanceMove(now: Chance | undefined, wasPct: number | null, wasLabel: string | null): ChanceMove | undefined {
  if (!now || wasPct == null || !wasLabel) return undefined;
  const [wasLow, wasHigh] = range(wasPct, wasLabel);
  const [low, high] = range(now.pct, now.label);
  // The smallest move both readings allow
  const move = low > wasHigh ? low - wasHigh : high < wasLow ? high - wasLow : 0;
  if (Math.abs(move) < (now.thin ? MIN_THIN_MOVE : MIN_MOVE)) return undefined;
  const exact = wasLow === wasHigh && low === high;
  return {
    was: wasLabel,
    up: move > 0,
    // Taken from the rounded figures on the page, so the sum always adds up
    points: exact ? Math.abs(Math.round(low) - Math.round(wasLow)) : undefined,
  };
}

export function tableChanges(standings: StandingEntry[], rows: SavedRow[], now = new Date()): TableChanges | undefined {
  const day = baselineDay(rows, now);
  if (!day) return undefined;
  const before = new Map(rows.filter(r => r.day === day).map(r => [r.teamId, r]));
  // A team can't have played fewer games than it had: the rows are from another season
  if (standings.some(t => t.gamesPlayed < (before.get(t.teamId)?.gamesPlayed ?? 0))) return undefined;

  const teams: Record<string, TeamChange> = {};
  let compared = 0;
  for (const team of standings) {
    const was = before.get(team.teamId);
    if (!was) continue;
    compared++;
    const change: TeamChange = {};
    if (was.rank > 0 && team.rank > 0 && was.rank !== team.rank) change.wasRank = was.rank;
    change.title = chanceMove(team.titleChance, was.titlePct, was.titleLabel);
    change.relegation = chanceMove(team.relegationChance, was.relegationPct, was.relegationLabel);
    if (change.wasRank || change.title || change.relegation) teams[team.teamId] = change;
  }
  if (compared === 0) return undefined;
  return { since: day, daysAgo: daysBetween(day, now), teams };
}
