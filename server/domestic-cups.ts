import { planFixtureRefresh } from "./fixture-refresh";
import { DOMESTIC_CUP_CONFIG, type DomesticCupData, type DomesticCupMatch, type DomesticCupFavorite } from "@shared/schema";
import { cached, getCacheTTL } from "./cache";
import { cupStatuses, cupFixture, eventRound, currentSeasonEvents, fetchSeasonEvents, isPlaceholder, matchState, type MatchState } from "./cup-events";
import { fetchCupWinnerOdds, settledValues, sortFavorites } from "./european-cups";
import { extractOdds } from "./match-odds";
import { darkLogo, sameTeam } from "./team-names";
import { getFootballSeason, resolveDomesticRound } from "./season";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseEvent(event: any): (DomesticCupMatch & { state: MatchState }) | null {
  const comp = event.competitions?.[0];
  if (!comp?.competitors || comp.competitors.length < 2) return null;
  const home = comp.competitors.find((c: any) => c.homeAway === "home") || comp.competitors[0];
  const away = comp.competitors.find((c: any) => c.homeAway === "away") || comp.competitors[1];
  if (isPlaceholder(home.team?.displayName) || isPlaceholder(away.team?.displayName)) return null;

  const state = matchState(event);
  const hasScore = state === "live" || state === "finished";
  const team = (c: any) => ({
    id: c.team?.id || "",
    name: c.team?.shortDisplayName || c.team?.displayName || "",
    abbreviation: c.team?.abbreviation || "",
    logo: darkLogo(c.team?.logo),
    score: hasScore && c.score != null && c.score !== "" && Number.isFinite(Number(c.score)) ? Number(c.score) : null,
    winner: state === "finished" && c.winner === true,
    penaltyScore: c.shootoutScore ?? null,
  });
  const round = eventRound(event);

  return {
    state,
    id: event.id || "",
    ...cupFixture(event),
    statusText: event.status?.type?.description || "Scheduled",
    homeTeam: team(home),
    awayTeam: team(away),
    note: comp.notes?.[0]?.headline || undefined,
    round: round && round !== "Unknown" && round !== "League Phase" ? round : undefined,
    odds: extractOdds(comp),
  };
}

async function buildFavorites(series: string, events: any[]): Promise<DomesticCupFavorite[]> {
  const odds = await fetchCupWinnerOdds(series);
  const statuses = cupStatuses(events);
  const teams = new Map<string, any>();
  for (const c of events.flatMap(e => e.competitions?.[0]?.competitors || [])) teams.set(c.team?.id, c.team);
  const list = Array.from(teams.values()).filter(t => t?.displayName);

  return sortFavorites(odds.map(o => {
    const team = list.find(t => sameTeam(t.displayName, o.teamName));
    return {
      teamName: o.teamName,
      teamLogo: team?.logo || undefined,
      chance: o.chance ?? undefined,
      isEliminated: o.isEliminated || statuses.get(team?.id)?.alive === false,
    };
  }));
}

export async function fetchDomesticCupData(slug: string): Promise<DomesticCupData> {
  return cached(`domestic-cup:${slug}`, getCacheTTL(), async () => {
    const config = DOMESTIC_CUP_CONFIG[slug];
    if (!config) throw new Error(`Unknown domestic cup: ${slug}`);

    const { events, readAt } = await fetchSeasonEvents(config.espnSlug); // oldest first
    const matches = events.map(parseEvent).filter((m): m is NonNullable<typeof m> => m !== null);
    const strip = ({ state: _state, ...match }: (typeof matches)[number]): DomesticCupMatch => match;

    const live = matches.filter(m => m.state === "live");
    const upcoming = matches.filter(m => m.state === "scheduled");
    const finished = matches.filter(m => m.state === "finished").reverse();
    // Matches within 10 days of the latest result belong to the same round
    const latest = finished[0] ? Date.parse(finished[0].date) : 0;
    const recent = finished.filter(m => latest - Date.parse(m.date) <= 10 * DAY_MS);

    // Fixtures define the current round; results only when none are named
    // (otherwise 16 finished Third Round ties outvote 8 posted Fourth Round ones).
    const next = [...live, ...upcoming];
    if (currentSeasonEvents(config.espnSlug, events)) {
      planFixtureRefresh(slug, events.map(cupFixture),
        [`events:${config.espnSlug}`, `domestic-cup:${slug}`], () => fetchDomesticCupData(slug));
    }
    const nextRounds = next.map(m => m.round).filter(Boolean);
    const currentRound = resolveDomesticRound(
      nextRounds.length > 0 ? nextRounds : recent.map(m => m.round),
      next.length,
      recent.length,
    );

    const favorites = config.kalshiTicker
      ? await buildFavorites(config.kalshiTicker, events).catch(error => {
          console.error(`[DomesticCup] ${config.shortName} odds unavailable:`, error);
          return [];
        })
      : [];

    return {
      slug,
      name: config.name,
      shortName: config.shortName,
      country: config.country,
      countryFlag: config.countryFlag,
      logo: config.logo,
      seasonLabel: getFootballSeason().label,
      currentRound,
      recentResults: recent.slice(0, 8).map(strip),
      upcomingMatches: next.slice(0, 8).map(strip),
      favorites: favorites.length > 0 ? favorites : undefined,
      lastUpdated: readAt,
    };
  });
}

export async function fetchAllDomesticCups(): Promise<DomesticCupData[]> {
  return settledValues(Object.keys(DOMESTIC_CUP_CONFIG).map(fetchDomesticCupData));
}
