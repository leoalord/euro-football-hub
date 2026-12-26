/**
 * Pre-match odds for finished games. ESPN's scoreboard drops them at full time, but each
 * match summary keeps DraftKings' closing prices.
 */
import type { LeagueSlug, Match, MatchOdds } from "@shared/schema";
import { cached } from "./cache";
import { fetchEspnJSON } from "./espn-json";
import { extractOdds } from "./match-odds";

const DAY = 24 * 60 * 60 * 1000;
const DRAFTKINGS = "100"; // other providers in the list include in-play prices
const AT_ONCE = 4;
/** After this the page goes ahead without the rest; the next refresh picks them up. */
const MAX_WAIT = 10_000;

export function closingOdds(summary: any): MatchOdds | undefined {
  const book = (summary?.pickcenter || []).find((p: any) => String(p?.provider?.id) === DRAFTKINGS);
  return book && extractOdds({ odds: [book] });
}

const queue: (() => Promise<void>)[] = [];
let running = 0;

/** At most a few summaries at a time, across all leagues. */
function limited<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    queue.push(() => task().then(resolve, reject));
    const next = () => {
      const job = running < AT_ONCE ? queue.shift() : undefined;
      if (!job) return;
      running++;
      void job().finally(() => {
        running--;
        next();
      });
    };
    next();
  });
}

/** Found prices never change, so they are kept. A match without any is tried again later. */
async function fetchClosingOdds(slug: LeagueSlug, id: string): Promise<MatchOdds | undefined> {
  const read = () => cached(`closing-odds:${id}`, 60 * DAY, () =>
    limited(async () => closingOdds(await fetchEspnJSON(`/site/v2/sports/soccer/${slug}/summary?event=${id}`, 6_000)) ?? null),
  { shouldCache: odds => odds !== null });
  return (await cached(`closing-odds-try:${id}`, 30 * 60 * 1000, () => read().catch(() => null), { staleMs: 0 })) ?? undefined;
}

/** The scoreboard sometimes has two of the three prices, which is no use for a win chance. */
export const isPriced = ({ odds }: Match) => odds?.homePct != null && odds.drawPct != null && odds.awayPct != null;

export async function withClosingOdds(slug: LeagueSlug, matches: Match[]): Promise<Match[]> {
  const found = new Map<string, MatchOdds>();
  const work = Promise.all(matches.filter(m => !isPriced(m)).map(async m => {
    const odds = await fetchClosingOdds(slug, m.id);
    if (odds) found.set(m.id, odds);
  }));
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise(r => { timer = setTimeout(r, MAX_WAIT); })]);
  clearTimeout(timer);
  return matches.map(m => (found.has(m.id) ? { ...m, odds: found.get(m.id) } : m));
}
