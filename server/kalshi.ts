import type { Chance, LeagueSlug } from "@shared/schema";
import { fetchKalshiMarkets, isSettled, marketChance } from "./kalshi-client";
import { sameTeam } from "./team-names";
import { cached, peekCache } from "./cache";

// Kalshi series tickers mapped to our league slugs
const TITLE_SERIES: Record<LeagueSlug, string> = {
  "eng.1": "KXPREMIERLEAGUE",
  "ger.1": "KXBUNDESLIGA",
  "ita.1": "KXSERIEA",
  "esp.1": "KXLALIGA",
  "fra.1": "KXLIGUE1",
};

const RELEGATION_SERIES: Record<LeagueSlug, string> = {
  "eng.1": "KXEPLRELEGATION",
  "ger.1": "KXBUNDESLIGARELEGATION",
  "ita.1": "KXSERIEARELEGATION",
  "esp.1": "KXLALIGARELEGATION",
  "fra.1": "KXLIGUE1RELEGATION",
};

export interface KalshiOdds {
  teamName: string; // Kalshi team name
  chance: Chance | null;
}

export interface LeagueOdds {
  title: KalshiOdds[];
  relegation: KalshiOdds[];
}

export function parseMarkets(markets: any[]): KalshiOdds[] {
  return markets
    .filter(m => !isSettled(m))
    .map(m => ({ teamName: m.no_sub_title || m.yes_sub_title || "", chance: marketChance(m) }))
    .filter(o => o.teamName);
}

const oddsKey = (slug: LeagueSlug) => `kalshi:${slug}`;

export async function fetchLeagueOdds(slug: LeagueSlug): Promise<LeagueOdds> {
  return cached(oddsKey(slug), 30 * 60 * 1000, async () => {
    const [title, relegation] = await Promise.all([
      fetchKalshiMarkets(TITLE_SERIES[slug]),
      fetchKalshiMarkets(RELEGATION_SERIES[slug]),
    ]);
    return { title: parseMarkets(title), relegation: parseMarkets(relegation) };
  }, {
    staleMs: 60 * 60 * 1000,
    shouldCache: odds => odds.title.length > 0 || odds.relegation.length > 0,
  });
}

/** When the odds currently in use were actually read from Kalshi. */
export function leagueOddsReadAt(slug: LeagueSlug): number | undefined {
  return peekCache(oddsKey(slug))?.timestamp;
}

export function findKalshiEntry(teamName: string, entries: KalshiOdds[]): KalshiOdds | undefined {
  return entries.find(o => sameTeam(o.teamName, teamName));
}
