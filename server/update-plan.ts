/** Decides when written updates run, from the fixture list. No I/O here. */
import { leagueSlugs } from "@shared/schema";
import { matchState } from "./cup-events";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Kickoff to final whistle, plus time for ESPN's table to catch up. */
const PLAY = 120 * MINUTE;
const SETTLE = 15 * MINUTE;
/** Games since the last update are included, so midweek league rounds aren't lost. */
const LOOKBACK = 5 * DAY;
/** A set missed for longer than this (server down) is left to the next update. */
const CATCH_UP = 6 * 60 * MINUTE;
/** How long to wait for extra time or a delayed game before writing without it. */
const MAX_WAIT = 90 * MINUTE;

/** League updates only follow games on these days. European cups follow every game day. */
const LEAGUE_DAYS = ["Fri", "Sat", "Sun", "Mon"];

export interface GameSet {
  id: string;
  scope: string;
  gameIds: string[];
  firstKickoff: number;
  lastKickoff: number;
  dueAt: number;
}

const londonDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
});

const kickoff = (event: any) => Date.parse(event.date);
const isLeague = (scope: string) => (leagueSlugs as readonly string[]).includes(scope);

/**
 * Splits each day into sets of games. Games that overlap belong together, and a
 * lone early game waits for the next one, so a day gives about two updates.
 */
export function planSets(scope: string, events: any[]): GameSet[] {
  const games = events
    // ESPN lists unconfirmed kickoffs at a placeholder time; they join the plan once confirmed
    .filter(e => matchState(e) !== "off" && e.competitions?.[0]?.timeValid !== false)
    .sort((a, b) => kickoff(a) - kickoff(b));

  const groups: any[][] = [];
  let day = "";
  for (const game of games) {
    const gameDay = londonDay.format(new Date(game.date));
    if (isLeague(scope) && !LEAGUE_DAYS.some(d => gameDay.startsWith(d))) continue;
    const current = groups[groups.length - 1];
    const joins = current && gameDay === day &&
      (current.length < 2 || kickoff(game) < kickoff(current[current.length - 1]) + PLAY);
    if (joins) current.push(game);
    else groups.push([game]);
    day = gameDay;
  }

  return groups.map(group => {
    const lastKickoff = kickoff(group[group.length - 1]);
    return {
      id: `${scope}:${new Date(lastKickoff).toISOString()}`,
      scope,
      gameIds: group.map(g => String(g.id)),
      firstKickoff: kickoff(group[0]),
      lastKickoff,
      dueAt: lastKickoff + PLAY + SETTLE,
    };
  });
}

/** The newest set that should have an update by now and doesn't. */
export function dueSet(sets: GameSet[], covered: Set<string>, now: number, catchUp = CATCH_UP): GameSet | undefined {
  return sets
    .filter(s => s.dueAt <= now && now < s.dueAt + catchUp && s.gameIds.some(id => !covered.has(id)))
    .pop();
}

/** Finished games to write about, or undefined while the set is still being played. */
export function gamesToCover(set: GameSet, freshEvents: any[], covered: Set<string>, now: number): any[] | undefined {
  const inSet = freshEvents.filter(e => set.gameIds.includes(String(e.id)));
  const playing = inSet.some(e => ["live", "scheduled"].includes(matchState(e)));
  if (inSet.length === 0 || (playing && now < set.dueAt + MAX_WAIT)) return undefined;
  return freshEvents.filter(e =>
    matchState(e) === "finished" && !covered.has(String(e.id)) &&
    kickoff(e) <= set.lastKickoff && kickoff(e) >= set.lastKickoff - LOOKBACK);
}
