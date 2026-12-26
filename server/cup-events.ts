import { observeFixtures } from "./competition-refresh";
/** ESPN cup fixtures for this season, and what they say about who is still in. */
import { cached, getCacheTTL, peekCache } from "./cache";
import { fetchEspnJSON } from "./espn-json";
import {
  collectRoundHints,
  currentSeasonScoreboardMonths,
  isInSeason,
  isLeagueOrGroupPhase,
  normalizeRoundName,
} from "./season";

const eventsKey = (espnSlug: string) => `events:${espnSlug}`;

/** Throws if any month can't be read: a partial season would mislabel teams. */
export async function fetchSeasonEvents(espnSlug: string) {
  return cached(eventsKey(espnSlug), getCacheTTL(), async () => {
    const pages = await Promise.all(
      currentSeasonScoreboardMonths().map(month =>
        fetchEspnJSON(`/site/v2/sports/soccer/${espnSlug}/scoreboard?dates=${month}&limit=300`),
      ),
    );
    const byId = new Map<string, any>();
    for (const event of pages.flatMap(p => p?.events || [])) {
      if (!event?.id || !event.date || !isInSeason(new Date(event.date))) continue;
      byId.set(event.id, event);
    }
    const events = Array.from(byId.values()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return { events, readAt: new Date().toISOString() };
  }, {
    waitForRefresh: true,
    onStore: ({ events }) => observeFixtures(espnSlug, events.map(event => ({
      id: event.id, ...cupFixture(event),
      scores: (event.competitions?.[0]?.competitors ?? []).flatMap((c: any) =>
        [c.team?.id, c.score, c.shootoutScore, c.advance]),
    }))),
  });
}

export function currentSeasonEvents(espnSlug: string, events: any[]): boolean {
  return peekCache<{ events: any[] }>(eventsKey(espnSlug))?.data.events === events;
}

export type MatchState = "scheduled" | "live" | "finished" | "off";

const statusType = (event: any) => event?.status?.type || event?.competitions?.[0]?.status?.type || {};

export function matchState(event: any): MatchState {
  const type = statusType(event);
  if (type.completed) return "finished";
  if (type.state === "in") return "live";
  if (type.state === "pre" || type.name === "STATUS_SCHEDULED") return "scheduled";
  return "off"; // postponed, abandoned, cancelled
}

/** ESPN has many in-play names (extra time, shootout); the page needs one. */
export function displayStatus(event: any): string {
  const name = statusType(event).name || "STATUS_SCHEDULED";
  return matchState(event) === "live" && name !== "STATUS_HALFTIME" ? "STATUS_IN_PROGRESS" : name;
}

export function cupFixture(event: any) {
  return {
    date: event.date || "",
    status: displayStatus(event),
    timeTbc: event.timeValid === false || event.competitions?.[0]?.timeValid === false || undefined,
  };
}

export function eventRound(event: any): string {
  return normalizeRoundName(collectRoundHints(event));
}

export function isPlaceholder(name: string): boolean {
  return !name || name.includes("Winner") || name.includes("TBD");
}

export function legNumber(event: any): number | undefined {
  const comp = event?.competitions?.[0];
  if (comp?.leg?.value) return Number(comp.leg.value);
  const note = comp?.notes?.[0]?.headline || "";
  return note.includes("1st Leg") ? 1 : note.includes("2nd Leg") ? 2 : undefined;
}

/**
 * The team a finished match sent through (or crowned), if it decided anything.
 * ESPN's `winner` flag only means "won this match", so it is ignored for
 * two-legged ties.
 */
export function progressedTeamId(event: any): string | undefined {
  if (matchState(event) !== "finished") return undefined;
  const comp = event.competitions?.[0];
  const sides: any[] = comp?.competitors || [];
  const leg = legNumber(event);
  if (leg === 1 || sides.length !== 2) return undefined;

  const advanced = sides.find(c => c.advance === true);
  if (advanced) return advanced.team?.id;
  const higher = (field: string) => {
    const [a, b] = sides.map(c => (c[field] == null ? NaN : Number(c[field])));
    return a > b ? sides[0].team?.id : b > a ? sides[1].team?.id : undefined;
  };
  const onPenalties = higher("shootoutScore");
  if (onPenalties) return onPenalties;
  if (leg === 2) return higher("aggregateScore");
  return sides.find(c => c.winner === true)?.team?.id;
}

export interface CupStatus {
  alive: boolean;
  stage?: string;
}

/**
 * Whether each team is still in a competition. Teams keep their place between
 * a win and the next draw, and lose it once knocked out. Teams whose position
 * can't be established are left out.
 */
export function cupStatuses(events: any[], leaguePhaseRanks: Map<string, number> = new Map()): Map<string, CupStatus> {
  const byTeam = new Map<string, any[]>();
  for (const event of events) {
    for (const c of event.competitions?.[0]?.competitors || []) {
      if (!c.team?.id || isPlaceholder(c.team.displayName || "")) continue;
      const list = byTeam.get(c.team.id) || [];
      list.push(event);
      byTeam.set(c.team.id, list);
    }
  }

  const result = new Map<string, CupStatus>();
  for (const [teamId, unsorted] of byTeam) {
    const matches = unsorted.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const last = matches.filter(m => matchState(m) === "finished").pop();
    const next = matches.find(m => {
      const state = matchState(m);
      if (state === "finished") return false;
      return state !== "off" || !last || Date.parse(m.date) > Date.parse(last.date);
    });
    if (next) {
      result.set(teamId, { alive: true, stage: eventRound(next) });
      continue;
    }
    if (!last) continue;

    const round = eventRound(last);
    if (isLeagueOrGroupPhase(round)) {
      const rank = leaguePhaseRanks.get(teamId);
      if (rank) result.set(teamId, rank <= 24 ? { alive: true, stage: "Through to the knockouts" } : { alive: false });
      continue;
    }
    if (legNumber(last) === 1) {
      result.set(teamId, { alive: true, stage: round });
      continue;
    }
    const through = progressedTeamId(last);
    if (!through) continue;
    const alive = through === teamId && round !== "Final";
    result.set(teamId, alive ? { alive, stage: `Won ${round}, next round to come` } : { alive });
  }
  return result;
}
