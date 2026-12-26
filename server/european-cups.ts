import { recentFormByTeam } from "./recent-form";
import { planFixtureRefresh } from "./fixture-refresh";
import { EURO_CUP_CONFIG, type Chance, type EuropeanCupData, type CupTeam, type CupMatch, type CupTie, type CupRound, type CupFavorite, type CupGroupTable, type CupLeaguePhase, type CupStandingRow } from "@shared/schema";
import { fetchKalshiMarkets, isEliminatedMarket, isSettled, marketChance, marketProbability } from "./kalshi-client";
import { cached, getCacheTTL, peekCache } from "./cache";
import { cupFixture, currentSeasonEvents, fetchSeasonEvents, isPlaceholder, legNumber, matchState, progressedTeamId } from "./cup-events";
import { fetchEspnJSON } from "./espn-json";
import { extractOdds } from "./match-odds";
import { darkLogo, sameTeam } from "./team-names";
import {
  KNOCKOUT_ROUND_ORDER,
  collectRoundHints,
  getFootballSeason,
  isLeagueOrGroupPhase,
  isQualifyingRound,
  leaguePhaseZone,
  normalizeRoundName,
} from "./season";

// ---- Kalshi ----

export interface CupWinnerOdds {
  teamName: string;
  chance: Chance | null;
  isEliminated: boolean;
}

interface AdvanceMarket {
  title: string;
  teamName: string;
  probability: number | null;
}

// Only the Champions League has markets on individual ties
const ADVANCE_SERIES: Record<string, string | undefined> = {
  "uefa.champions": "KXUCLADVANCE",
};

export function parseCupWinnerOdds(markets: any[]): CupWinnerOdds[] {
  return markets
    .map(m => ({
      teamName: m.no_sub_title || m.yes_sub_title || "",
      chance: marketChance(m),
      isEliminated: isEliminatedMarket(m),
    }))
    .filter(o => o.teamName);
}

export async function fetchCupWinnerOdds(series: string): Promise<CupWinnerOdds[]> {
  return cached(
    `kalshi:cup:${series}`,
    30 * 60 * 1000,
    async () => parseCupWinnerOdds(await fetchKalshiMarkets(series)),
  );
}

async function fetchAdvanceMarkets(series: string | undefined): Promise<AdvanceMarket[]> {
  if (!series) return [];
  return cached(`kalshi:advance:${series}`, 15 * 60 * 1000, async () => {
    // Tie markets are dated by match, not season; open ones are always current.
    const markets = await fetchKalshiMarkets(series, { currentSeasonOnly: false });
    return markets.filter(m => !isSettled(m)).map(m => ({
      title: m.title || "",
      teamName: m.no_sub_title || m.yes_sub_title || "",
      probability: marketProbability(m),
    }));
  });
}

function advanceOddsForTie(team1: string, team2: string, markets: AdvanceMarket[]): { team1: number; team2: number } | null {
  const a = markets.find(m => sameTeam(m.teamName, team1));
  const b = markets.find(m => sameTeam(m.teamName, team2) && m.title === a?.title);
  if (a?.probability == null || b?.probability == null) return null;
  return { team1: a.probability, team2: b.probability };
}

export function findCupOdds(teamName: string, odds: CupWinnerOdds[]): CupWinnerOdds | undefined {
  return odds.find(o => sameTeam(o.teamName, teamName));
}

// ---- ESPN ----

/** Falls back to the calendar, which only holds for European competitions. */
function roundOf(event: any): string {
  return normalizeRoundName(collectRoundHints(event), event.date ? new Date(event.date) : undefined);
}

function sides(event: any): { home: any; away: any } | null {
  const competitors = event.competitions?.[0]?.competitors || [];
  if (competitors.length < 2) return null;
  return {
    home: competitors.find((c: any) => c.homeAway === "home") || competitors[0],
    away: competitors.find((c: any) => c.homeAway === "away") || competitors[1],
  };
}

function parseMatch(event: any): CupMatch | null {
  const pair = sides(event);
  if (!pair) return null;
  const comp = event.competitions[0];
  const state = matchState(event);
  const hasScore = state === "live" || state === "finished";
  const team = (c: any) => ({
    id: c.team?.id || "",
    name: c.team?.displayName || c.team?.name || "",
    abbreviation: c.team?.abbreviation || c.team?.shortDisplayName || "",
    logo: darkLogo(c.team?.logo || c.team?.logos?.[0]?.href),
    score: hasScore && c.score != null && c.score !== "" && Number.isFinite(Number(c.score)) ? Number(c.score) : null,
  });
  const homeTeam = team(pair.home);
  const awayTeam = team(pair.away);
  if (isPlaceholder(homeTeam.name) || isPlaceholder(awayTeam.name)) return null;

  const leg = legNumber(event);
  const type = comp.status?.type || {};
  return {
    id: event.id,
    ...cupFixture(event),
    statusDetail: type.shortDetail || type.detail || "",
    homeTeam,
    awayTeam,
    leg: leg === 1 ? "1st Leg" : leg === 2 ? "2nd Leg" : undefined,
    odds: extractOdds(comp),
  };
}

const justTeam = ({ id, name, abbreviation, logo }: CupTeam): CupTeam => ({ id, name, abbreviation, logo });

/** Group knockout events into ties. A tie is complete only once someone is through. */
export function buildRounds(events: any[], advance: AdvanceMarket[] = []): CupRound[] {
  const rounds = new Map<string, Map<string, { event: any; match: CupMatch }[]>>();
  for (const event of events) {
    const round = roundOf(event);
    if (!rounds.has(round)) rounds.set(round, new Map());
    const match = parseMatch(event);
    if (!match) continue; // teams not known yet; the round is still listed
    const key = [match.homeTeam.id, match.awayTeam.id].sort().join("-");
    const ties = rounds.get(round)!;
    ties.set(key, [...(ties.get(key) || []), { event, match }]);
  }

  const position = (name: string) => {
    const i = (KNOCKOUT_ROUND_ORDER as readonly string[]).indexOf(name);
    return i === -1 ? KNOCKOUT_ROUND_ORDER.length : i;
  };

  const built = Array.from(rounds.entries())
    .sort(([a], [b]) => position(a) - position(b))
    .map(([name, ties]) => ({
      name,
      isCurrent: false,
      ties: Array.from(ties.values()).map(legs => buildTie(legs, advance)),
    }));
  const active = built.find(r => r.ties.some(t => !t.isComplete));
  if (active) active.isCurrent = true;
  return built;
}

function buildTie(legs: { event: any; match: CupMatch }[], advance: AdvanceMarket[]): CupTie {
  legs.sort((a, b) => Date.parse(a.match.date) - Date.parse(b.match.date));
  const team1 = justTeam(legs[0].match.homeTeam);
  const team2 = justTeam(legs[0].match.awayTeam);

  let goals1 = 0;
  let goals2 = 0;
  let started = false;
  for (const { match } of legs) {
    if (match.homeTeam.score === null || match.awayTeam.score === null) continue;
    started = true;
    const team1Home = match.homeTeam.id === team1.id;
    goals1 += team1Home ? match.homeTeam.score : match.awayTeam.score;
    goals2 += team1Home ? match.awayTeam.score : match.homeTeam.score;
  }

  const last = legs[legs.length - 1].event;
  let winner = progressedTeamId(last);
  // Both legs finished but ESPN hasn't flagged who is through yet
  const bothPlayed = legs.length >= 2 && legs.every(l => matchState(l.event) === "finished");
  if (!winner && bothPlayed && goals1 !== goals2) winner = goals1 > goals2 ? team1.id : team2.id;

  const note: string = last.competitions?.[0]?.notes?.[0]?.headline || "";
  const odds = winner ? null : advanceOddsForTie(team1.name, team2.name, advance);
  return {
    team1,
    team2,
    matches: legs.map(l => l.match),
    aggregateScore: started ? `${goals1}-${goals2}` : undefined,
    aggregateNote: winner && /advance|win/.test(note) ? note.split(" - ").pop() : undefined,
    winner,
    isComplete: !!winner,
    team1AdvanceOdds: odds?.team1,
    team2AdvanceOdds: odds?.team2,
  };
}

function parseStandingEntries(entries: any[], finished: boolean): CupStandingRow[] {
  return entries.map((entry: any) => {
    const getStat = (name: string): number =>
      Number((entry.stats || []).find((s: any) => s.name === name)?.value) || 0;
    const rank = getStat("rank") || Number(entry.team?.rank) || 0;
    return {
      rank,
      team: {
        id: entry.team?.id || "",
        name: entry.team?.displayName || entry.team?.name || "",
        abbreviation: entry.team?.abbreviation || "",
        logo: darkLogo(entry.team?.logos?.[0]?.href || entry.team?.logo),
      },
      gamesPlayed: getStat("gamesPlayed"),
      wins: getStat("wins"),
      draws: getStat("ties"),
      losses: getStat("losses"),
      goalsFor: getStat("pointsFor"),
      goalsAgainst: getStat("pointsAgainst"),
      goalDifference: getStat("pointDifferential"),
      points: getStat("points"),
      // ESPN's own note says "Qualifies for round of 16" with matches still to play
      ...leaguePhaseZone(rank, finished),
    };
  }).filter(row => row.team.id && !isPlaceholder(row.team.name));
}

async function fetchRawTables(espnSlug: string): Promise<any[]> {
  return cached(`cup-table:${espnSlug}`, getCacheTTL(), async () => {
    const data = await fetchEspnJSON(`/v2/sports/soccer/${espnSlug}/standings`);
    const children = Array.isArray(data?.children) && data.children.length > 0
      ? data.children
      : data?.standings ? [data] : [];
    const thisSeason = getFootballSeason().startYear;
    return children
      .map((child: any) => ({
        name: child.name || child.abbreviation || "League Phase",
        season: child.standings?.season,
        entries: child.standings?.entries || [],
      }))
      // Before the new league phase starts ESPN still serves last season's table
      .filter((t: any) => t.entries.length > 0 && (!t.season || t.season === thisSeason));
  });
}

/** League-phase positions by team id, for working out who is still in. */
export async function fetchLeaguePhaseRanks(espnSlug: string): Promise<Map<string, number>> {
  const tables = peekCache<any[]>(`cup-table:${espnSlug}`)?.data ?? await fetchRawTables(espnSlug);
  const rows = tables.flatMap(t => parseStandingEntries(t.entries, false));
  return new Map(rows.map(r => [r.team.id, r.rank]));
}

export function buildLeaguePhase(events: any[], rawTables: any[]): CupLeaguePhase | undefined {
  const finished = events.length > 0 && events.every(e => matchState(e) === "finished");
  const tables: CupGroupTable[] = rawTables.map(t => ({
    name: t.name,
    standings: parseStandingEntries(t.entries, finished).sort((a, b) => a.rank - b.rank),
  }));
  const parsed = events
    .map(event => ({ state: matchState(event), match: parseMatch(event) }))
    .filter((m): m is { state: ReturnType<typeof matchState>; match: CupMatch } => m.match !== null);
  if (parsed.length === 0 && tables.length === 0) return undefined;

  // Compute every team's form before limiting the results feed to ten matches.
  const results = parsed.filter(m => m.state === "finished").map(m => m.match).reverse();
  const forms = recentFormByTeam(results);
  for (const table of tables) {
    for (const row of table.standings) row.recentForm = forms.get(row.team.id);
  }

  const isGroups = tables.length > 1 && tables.every(t => /^group\s/i.test(t.name));
  return {
    label: isGroups ? "Group Stage" : "League Phase",
    tables,
    recentMatches: results.slice(0, 10),
    // Live matches lead the list; rows show their score
    upcomingMatches: [
      ...parsed.filter(m => m.state === "live"),
      ...parsed.filter(m => m.state === "scheduled" || m.state === "off"),
    ].map(m => m.match).slice(0, 12),
  };
}

export function sortFavorites<T extends { chance?: Chance; isEliminated: boolean }>(favorites: T[]): T[] {
  return favorites.sort((a, b) =>
    Number(a.isEliminated) - Number(b.isEliminated) || (b.chance?.pct ?? -1) - (a.chance?.pct ?? -1));
}

function buildFavorites(odds: CupWinnerOdds[], ties: CupTie[], teams: CupTeam[]): CupFavorite[] {
  const knockedOutBy = new Map<string, string>();
  for (const tie of ties) {
    if (!tie.winner) continue;
    const [won, lost] = tie.winner === tie.team1.id ? [tie.team1, tie.team2] : [tie.team2, tie.team1];
    knockedOutBy.set(lost.id, won.name);
  }
  return sortFavorites(odds.map(o => {
    const team = teams.find(t => sameTeam(t.name, o.teamName))
      ?? { id: o.teamName, name: o.teamName, abbreviation: o.teamName.slice(0, 3).toUpperCase(), logo: "" };
    const eliminatedBy = knockedOutBy.get(team.id);
    return {
      team,
      chance: o.chance ?? undefined,
      isEliminated: o.isEliminated || !!eliminatedBy,
      eliminatedBy,
    };
  }));
}

/** Which stage to show. Finished knockouts never fall back to the league table. */
export function currentStage(
  rounds: CupRound[],
  leaguePhase: CupLeaguePhase | undefined,
  hasQualifying: boolean,
): { phase: NonNullable<EuropeanCupData["phase"]>; currentRound: string } {
  const active = rounds.find(r => r.isCurrent);
  if (active) return { phase: "knockout", currentRound: active.name };
  const lastPlayed = rounds.filter(r => r.ties.length > 0).pop();
  if (lastPlayed) {
    lastPlayed.isCurrent = true;
    return { phase: "knockout", currentRound: lastPlayed.name };
  }
  if (leaguePhase) return { phase: "league", currentRound: leaguePhase.label };
  return hasQualifying
    ? { phase: "qualifying", currentRound: "Qualifying" }
    : { phase: "knockout", currentRound: "TBD" };
}

// ---- Main export ----

export async function fetchEuropeanCupData(slug: string): Promise<EuropeanCupData> {
  return cached(`eurocup:${slug}`, getCacheTTL(), async () => {
    const config = EURO_CUP_CONFIG[slug];
    if (!config) throw new Error(`Unknown European cup: ${slug}`);

    const unavailable = (what: string) => (error: unknown): any[] => {
      console.error(`[EuroCup] ${config.shortName} ${what} unavailable:`, error);
      return [];
    };
    const [{ events, readAt }, odds, advance, rawTables] = await Promise.all([
      fetchSeasonEvents(config.espnSlug),
      fetchCupWinnerOdds(config.kalshiTicker).catch(unavailable("odds")) as Promise<CupWinnerOdds[]>,
      fetchAdvanceMarkets(ADVANCE_SERIES[slug]).catch(unavailable("tie odds")) as Promise<AdvanceMarket[]>,
      fetchRawTables(config.espnSlug).catch(unavailable("table")),
    ]);

    if (currentSeasonEvents(config.espnSlug, events)) {
      planFixtureRefresh(slug, events.map(cupFixture),
        [`events:${config.espnSlug}`, `cup-table:${config.espnSlug}`, `eurocup:${slug}`], () => fetchEuropeanCupData(slug));
    }
    const league = events.filter(e => isLeagueOrGroupPhase(roundOf(e)));
    const qualifying = events.filter(e => isQualifyingRound(roundOf(e)));
    const knockout = events.filter(e => !league.includes(e) && !qualifying.includes(e));

    const leaguePhase = buildLeaguePhase(league, rawTables);
    const rounds = buildRounds(knockout, advance);
    const stage = currentStage(rounds, leaguePhase, qualifying.length > 0);

    const teams = new Map<string, CupTeam>();
    for (const row of (leaguePhase?.tables || []).flatMap(t => t.standings)) teams.set(row.team.id, row.team);
    for (const event of events) {
      const match = parseMatch(event);
      for (const team of match ? [match.homeTeam, match.awayTeam] : []) {
        if (!teams.has(team.id)) teams.set(team.id, justTeam(team));
      }
    }

    return {
      slug,
      name: config.name,
      shortName: config.shortName,
      logo: config.logo,
      seasonLabel: getFootballSeason().label,
      ...stage,
      rounds,
      leaguePhase,
      favorites: buildFavorites(odds, rounds.flatMap(r => r.ties), Array.from(teams.values())),
      lastUpdated: readAt,
    };
  });
}

export async function fetchAllEuropeanCups(): Promise<EuropeanCupData[]> {
  return settledValues(Object.keys(EURO_CUP_CONFIG).map(fetchEuropeanCupData));
}

/** One competition being down shouldn't hide the others. */
export async function settledValues<T>(promises: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(promises);
  const values: T[] = [];
  let failure: unknown;
  for (const r of results) {
    if (r.status === "fulfilled") values.push(r.value);
    else {
      failure = r.reason;
      console.error("[cups] competition unavailable:", r.reason);
    }
  }
  if (values.length === 0 && failure) throw failure;
  return values;
}
