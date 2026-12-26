import { RESULT_DELAY } from "./fixture-refresh";
import type { CupMatch, DomesticCupData, DomesticCupMatch, EuropeanCupData, LeagueData, Match } from "./schema";

const MINUTE = 60_000;
// Allow two missed five-minute updates. Never promote an old score to a final.
const MAX_LIVE_AGE = 15 * MINUTE;
export const PENDING = "Awaiting update";

export function isPlaying(match: { status: string }) {
  return /progress|half/i.test(match.status);
}

/** Use the scoreboard's read time, not the browser cache time or the standings timestamp. */
export function awaitingUpdate(
  match: { status: string; date: string; timeTbc?: boolean },
  readAt: string | undefined,
  now: number,
) {
  const kickoff = Date.parse(match.date);
  if (isPlaying(match)) {
    const read = Date.parse(readAt ?? "");
    const age = now - read;
    // After the scheduled check, only a new report can confirm play is continuing.
    if (now >= kickoff + RESULT_DELAY && read < kickoff + RESULT_DELAY) return true;
    return !(age >= -MINUTE && age < MAX_LIVE_AGE && kickoff <= now && now - kickoff < 4 * 60 * MINUTE);
  }
  return !match.timeTbc && /scheduled|^pre\b/i.test(match.status) && kickoff <= now;
}

export function checkedMatch<T extends Match | CupMatch | DomesticCupMatch>(match: T, readAt: string | undefined, now: number): T {
  if (!awaitingUpdate(match, readAt, now)) return match;
  return {
    ...match,
    status: PENDING,
    statusDetail: undefined,
    odds: undefined,
    reason: undefined,
    homeTeam: { ...match.homeTeam, score: null },
    awayTeam: { ...match.awayTeam, score: null },
  };
}

// Rank determines which matches get context. The schedule always follows kickoff time.
export function byKickoff(a: { date: string }, b: { date: string }) {
  return Date.parse(a.date) - Date.parse(b.date);
}

export function leagueFixtures(league: LeagueData, now: number) {
  const finished = new Set([...league.latestResults, ...league.recentMatches].map(m => m.id));
  const check = (matches: Match[]) => matches.filter(m => !finished.has(m.id))
    .map(m => checkedMatch(m, league.fixturesReadAt, now))
    .sort(byKickoff);
  return { ...league, nextMatches: check(league.nextMatches), upcomingMatches: check(league.upcomingMatches) };
}

export function cupFixtures(cup: EuropeanCupData, now: number): EuropeanCupData {
  const check = (match: CupMatch) => checkedMatch(match, cup.lastUpdated, now);
  const phase = cup.leaguePhase;
  return {
    ...cup,
    leaguePhase: phase && { ...phase, upcomingMatches: phase.upcomingMatches.map(check).sort(byKickoff) },
    rounds: cup.rounds.map(round => ({
      ...round,
      ties: round.ties.map(tie => {
        if (tie.isComplete) return tie;
        const matches = tie.matches.map(check);
        if (!matches.some(m => m.status === PENDING)) return tie;
        return { ...tie, matches, aggregateScore: undefined, team1AdvanceOdds: undefined, team2AdvanceOdds: undefined };
      }),
    })),
  };
}

export function domesticFixtures(cup: DomesticCupData, now: number) {
  return { ...cup, upcomingMatches: cup.upcomingMatches.map(m => checkedMatch(m, cup.lastUpdated, now)).sort(byKickoff) };
}
