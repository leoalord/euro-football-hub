/** Orders a league's stories by the results and races they are about. No I/O here. */
import { HEADLINES, type Article, type LeagueData, type LeagueSlug, type Match, type StandingEntry } from "@shared/schema";
import { currentTable, raceEdges, teamStake } from "./ranking";

const DAY = 24 * 60 * 60 * 1000;
const MAX_AGE = 14 * DAY;
/** Roundups tag a dozen teams or more, so their tags say nothing about any one of them. */
const MAX_TEAMS = 4;
const FILLER = /transfer (rumou?rs|news|talk)|rumou?rs|\bkits?\b|jersey|how to watch|kick-?off time|sweaters?|youtuber|signing\b|transfer target|power ranking|ranking the|quiz/i;

const HIGHLIGHTS = /highlights/i;
const OTHER_COMPETITION = /intercontinental|club world cup|world cup|super cup|supercopa|supercoppa/i;
/** "Go 11 points clear" stops being true once a later match is played. */
const TABLE_CLAIM = /points? (clear|ahead|behind|adrift|off)|\bgo(es)? (top|clear|second|third)|moves? (top|clear)|into top/i;
/** A team tag alone doesn't make a story about the race: police calls and awards carry one too. */
const ABOUT_FOOTBALL = /title|relegat|race|lead(s|er|ers)?\b|\btop\b|table|points?\b|docked|\bw[io]n(s|ning)?\b|beat|loss|lose|defeat|dr[ae]w|slump|unbeaten|record|injur|out for|sidelined|miss(es)?\b|\bbans?\b|banned|suspen|sack|appoint|charges|verdict|appeal|punish/i;

const words = (headline: string) => new Set(headline.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(w => w.length > 3));

function similar(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  const shared = Array.from(x).filter(w => y.has(w)).length;
  return shared >= 3 && shared / Math.min(x.size, y.size) >= 0.7;
}

const sharesTeam = (a: Article, b: Article) => !!a.teamIds?.some(id => b.teamIds?.includes(id));
const sameTeams = (a: Article, b: Article) =>
  a.teamIds?.length === b.teamIds?.length && !!a.teamIds?.every(id => b.teamIds?.includes(id));

/** Similar wording alone isn't enough: two match previews can differ only in the teams. */
export function isDuplicate(a: Article, b: Article): boolean {
  if (a.url === b.url || a.id === b.id) return true;
  if (a.eventId && a.eventId === b.eventId && a.type === b.type && a.type === "Recap") return true;
  if (a.eventId && b.eventId && a.eventId !== b.eventId) return false;
  const close = Math.abs(Date.parse(a.published) - Date.parse(b.published)) < 2 * DAY;
  return close && sharesTeam(a, b) && sameTeams(a, b) && similar(a.headline, b.headline);
}

const isOutdated = (a: Article, results: Match[]) =>
  TABLE_CLAIM.test(a.headline) && results.some(m => Date.parse(m.date) > Date.parse(a.published));

export function rankNews(articles: Article[], results: Match[], upcoming: Match[], standings: StandingEntry[], slug: LeagueSlug, now = Date.now()): Article[] {
  const edges = raceEdges(standings, slug);
  const table = currentTable(standings);
  // Each list has its own scale, so a match counts by its size against the biggest in the list
  const weigh = (matches: Match[]) => {
    const top = Math.max(1, ...matches.map(m => m.importance ?? 0));
    return new Map(matches.map(m => [m.id, (m.importance ?? 0) / top]));
  };
  const resultWeight = weigh(results);
  const nextWeight = weigh(upcoming);

  const score = (a: Article): number => {
    if (FILLER.test(a.headline)) return 0;
    if (HIGHLIGHTS.test(a.headline)) return 7; // a video of a result already listed
    if (OTHER_COMPETITION.test(a.headline)) return 6;
    if (isOutdated(a, results)) return 6;
    // ESPN also tags opinion and transfer talk with a team's next match
    const relevant = ABOUT_FOOTBALL.test(`${a.headline} ${a.description}`);
    if (a.eventId && resultWeight.has(a.eventId)) return 60 + 40 * resultWeight.get(a.eventId)!;
    if (a.eventId && nextWeight.has(a.eventId) && !relevant) return 9;
    if (a.eventId && nextWeight.has(a.eventId)) return 15 + 35 * nextWeight.get(a.eventId)!;
    if (a.eventId) return 3; // about a match before the latest round
    const teams = a.teamIds ?? [];
    if (teams.length === 0 || teams.length > MAX_TEAMS) return 5;
    const after = results.filter(m =>
      (teams.includes(m.homeTeam.id) || teams.includes(m.awayTeam.id)) && Date.parse(a.published) > Date.parse(m.date));
    const result = Math.max(0, ...after.map(m => resultWeight.get(m.id)!));
    const race = Math.max(0, ...teams.map(id => teamStake(table, id, edges)));
    // Most of a story's value is gone after a few days
    const fresh = Math.max(0.3, 1 - (now - Date.parse(a.published)) / (7 * DAY));
    // What a ruling does to the table matters more than who played last
    const ruling = race > 0 && /\b(charges|verdict|docked|deduct)/i.test(a.headline) ? 25 : 0;
    return 10 + ruling * fresh + (25 * result + 20 * race) * fresh * (relevant ? 1 : 0.3);
  };

  const newestFirst = articles
    .filter(a => a.headline && a.url && now - Date.parse(a.published) < MAX_AGE)
    .sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const unique: Article[] = [];
  for (const article of newestFirst) if (!unique.some(u => isDuplicate(u, article))) unique.push(article);
  const sorted = unique.map(article => ({ article, score: score(article) })).sort((a, b) => b.score - a.score);
  // One story per match first; more on the same match follow the other matches and races
  const covered = new Set<string>();
  for (const entry of sorted) {
    const { eventId } = entry.article;
    if (!eventId) continue;
    if (covered.has(eventId)) entry.score = Math.min(entry.score, 8);
    covered.add(eventId);
  }
  return sorted
    .sort((a, b) => b.score - a.score)
    .map(({ article }) => article);
}

const FRESH = 10 * DAY;
const PER_TEAM = 3;

/**
 * The headlines for the page with every league: each league's best, skipping any already shown above. Older
 * stories stay only when they are about a listed match, and no team fills the list alone. A short list beats
 * filler or a headline the table has overtaken.
 */
export function withoutRepeats(leagues: LeagueData[], now = Date.now()): LeagueData[] {
  const seen = new Set<string>();
  return leagues.map(league => {
    const listed = new Set([...(league.latestResults ?? []), ...(league.nextMatches ?? [])].map(m => m.id));
    const perTeam = new Map<string, number>();
    const news = league.news.filter(a => {
      if (seen.has(a.url) || FILLER.test(a.headline) || isOutdated(a, league.latestResults ?? [])) return false;
      if (now - Date.parse(a.published) > FRESH && !(a.eventId && listed.has(a.eventId))) return false;
      const team = a.teamIds?.length === 1 ? a.teamIds[0] : undefined;
      if (!team) return true;
      perTeam.set(team, (perTeam.get(team) ?? 0) + 1);
      return perTeam.get(team)! <= PER_TEAM;
    }).slice(0, HEADLINES);
    news.forEach(a => seen.add(a.url));
    return { ...league, news };
  });
}
