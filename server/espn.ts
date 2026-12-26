import { darkLogo } from "./team-names";
import { LEAGUES, COMPETITIONS, LEAGUE_CUPS, EURO_COMPS, type Chance, type LeagueSlug, type StandingEntry, type Match, type Article, type LeagueData, type LeagueInsights } from "@shared/schema";
import { fetchLeagueOdds, findKalshiEntry, leagueOddsReadAt, type LeagueOdds } from "./kalshi";
import { cached, getCacheTTL, peekCache } from "./cache";
import { cupStatuses, fetchSeasonEvents } from "./cup-events";
import { fetchLeaguePhaseRanks } from "./european-cups";
import { fetchEspnJSON } from "./espn-json";
import { extractOdds } from "./match-odds";
import { tableChanges } from "./changes";
import { withClosingOdds } from "./closing-odds";
import { recentHistory } from "./history";
import { rankNews } from "./news";
import { lateGoal, latestRound, rankResults, rankUpcoming } from "./ranking";
import { getFootballSeason, isEventInWindow, scoreboardMonths } from "./season";

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * ESPN's label for a table position, worded so it never claims a result.
 * It calls Serie A's bottom three "Relegated" from the first week.
 */
export function zoneLabel(description?: string): string | undefined {
  if (!description) return undefined;
  if (/relegation play.?off/i.test(description)) return "Relegation play-off";
  if (/relegat/i.test(description)) return "Relegation zone";
  return description;
}

/**
 * European places run unbroken from the top while a season is being played. ESPN sometimes leaves a
 * stray one further down (last season's cup winner), so any below a gap is dropped.
 */
export function dropStrayZones(standings: StandingEntry[]): void {
  if (standings.every(t => t.gamesRemaining === 0)) return;
  const gap = standings.findIndex(t => !t.zone);
  if (gap === -1) return;
  for (const team of standings.slice(gap)) {
    if (team.zone && !/relegation/i.test(team.zone)) {
      team.zone = undefined;
      team.zoneColor = undefined;
    }
  }
}

/** Fills in outcomes that no remaining result can change. */
export function markConfirmed(standings: StandingEntry[], slug: LeagueSlug): void {
  if (standings.length === 0) return;
  const seasonOver = standings.every(t => t.gamesRemaining === 0);
  const directlyDown = LEAGUES[slug].relegationSpots;
  const safePlaces = standings.length - directlyDown;
  for (const team of standings) {
    const others = standings.filter(t => t !== team);
    const max = team.maxPossiblePoints ?? Infinity;
    if (seasonOver ? team.rank === 1 : others.every(t => (t.maxPossiblePoints ?? Infinity) < team.points)) {
      team.confirmed = "champions";
    } else if (seasonOver ? team.rank > safePlaces : others.filter(t => t.points > max).length >= safePlaces) {
      team.confirmed = "relegated";
    }
  }
}

export async function fetchStandings(slug: LeagueSlug): Promise<StandingEntry[]> {
  return cached(`standings:${slug}`, getCacheTTL(), async () => {
    try {
      const data = await fetchEspnJSON(`/v2/sports/soccer/${slug}/standings`);
      const table = data?.children?.[0]?.standings;
      // Between seasons ESPN keeps serving last season's table
      const isCurrent = !table?.season || table.season === getFootballSeason().startYear;
      const entries = isCurrent ? table?.entries || [] : [];
      const totalGames = LEAGUES[slug].totalGames;

      const standings: StandingEntry[] = entries.map((entry: any) => {
        const stats = entry.stats || [];
        const getStat = (name: string): number => {
          const stat = stats.find((s: any) => s.name === name);
          return stat ? Number(stat.value) || 0 : 0;
        };

        const gp = getStat("gamesPlayed");
        const pts = getStat("points");
        const remaining = Math.max(0, totalGames - gp);

        return {
          rank: getStat("rank"),
          teamId: entry.team?.id || "",
          teamName: entry.team?.displayName || entry.team?.name || "",
          teamAbbreviation: entry.team?.abbreviation || "",
          teamLogo: darkLogo(entry.team?.logos?.[0]?.href),
          gamesPlayed: gp,
          wins: getStat("wins"),
          draws: getStat("ties"),
          losses: getStat("losses"),
          goalsFor: getStat("pointsFor"),
          goalsAgainst: getStat("pointsAgainst"),
          goalDifference: getStat("pointDifferential"),
          points: pts,
          form: stats.find((s: any) => s.name === "overall")?.displayValue || "",
          zone: zoneLabel(entry.note?.description),
          zoneColor: entry.note?.color || undefined,
          gamesRemaining: remaining,
          ppg: gp > 0 ? Math.round((pts / gp) * 100) / 100 : 0,
          maxPossiblePoints: pts + (remaining * 3),
        };
      });

      standings.sort((a, b) => a.rank - b.rank);
      dropStrayZones(standings);
      markConfirmed(standings, slug);
      return standings;
    } catch (error) {
      console.error(`Error fetching standings for ${slug}:`, error);
      return [];
    }
  }, { shouldCache: (standings) => standings.length > 0 });
}

export function parseScoreboardEvents(events: any[], rankMap: Map<string, number>): Match[] {
  const matches: Match[] = [];

  for (const event of events) {
    const comp = event.competitions?.[0];
    const competitors = comp?.competitors || [];
    const home = competitors.find((c: any) => c.homeAway === "home") || competitors[0];
    const away = competitors.find((c: any) => c.homeAway === "away") || competitors[1];
    const status = comp?.status?.type;
    const odds = extractOdds(comp);
    // ESPN gives a match that was called off before kickoff a 0-0 score
    const neverPlayed = /postpon|cancel/i.test(status?.description || "");
    const score = (side: any) => (side?.score != null && !neverPlayed ? Number(side.score) : null);

    const match: Match = {
      id: event.id || "",
      date: event.date || "",
      status: status?.description || "Scheduled",
      statusDetail: status?.detail || undefined,
      homeTeam: {
        id: home?.team?.id || "",
        name: home?.team?.displayName || home?.team?.name || "",
        abbreviation: home?.team?.abbreviation || "",
        logo: darkLogo(home?.team?.logo),
        score: score(home),
        form: home?.form || undefined,
        rank: rankMap.get(home?.team?.id) || undefined,
      },
      awayTeam: {
        id: away?.team?.id || "",
        name: away?.team?.displayName || away?.team?.name || "",
        abbreviation: away?.team?.abbreviation || "",
        logo: darkLogo(away?.team?.logo),
        score: score(away),
        form: away?.form || undefined,
        rank: rankMap.get(away?.team?.id) || undefined,
      },
      odds,
    };

    if (comp?.timeValid === false) match.timeTbc = true;
    if (status?.completed && match.homeTeam.score !== null && match.awayTeam.score !== null) {
      match.lateGoal = lateGoal(comp?.details, match.homeTeam.id, match.homeTeam.score, match.awayTeam.score);
    }

    matches.push(match);
  }

  return matches;
}

async function fetchMatchesForDateRange(slug: LeagueSlug, start: Date, end: Date): Promise<Match[]> {
  const standings = await fetchStandings(slug);
  const rankMap = new Map<string, number>();
  standings.forEach(s => rankMap.set(s.teamId, s.rank));

  // Any month failing fails the lot, so the cache keeps the last full set
  const pages = await Promise.all(
    scoreboardMonths(start, end).map(month =>
      fetchEspnJSON(`/site/v2/sports/soccer/${slug}/scoreboard?dates=${month}&limit=300`),
    ),
  );

  const seen = new Set<string>();
  const matches: Match[] = [];
  for (const page of pages) {
    const events = (page?.events || []).filter((e: any) => isEventInWindow(e, start, end));
    for (const match of parseScoreboardEvents(events, rankMap)) {
      if (!match.id || seen.has(match.id)) continue;
      seen.add(match.id);
      matches.push(match);
    }
  }
  return matches;
}

interface LeagueMatches {
  recent: Match[];
  live: Match[];
  upcoming: Match[];
}

function isCompletedStatus(status: string): boolean {
  const st = status.toLowerCase();
  return st.includes("full") || st.includes("final");
}

/** Kept in the list so the page can say so, but not ranked: the listed kickoff no longer holds. */
const CALLED_OFF = /postpon|cancel|abandon|suspend|delay/i;

function isUpcomingStatus(status: string): boolean {
  const st = status.toLowerCase();
  return st.includes("scheduled") || st.includes("pre") || CALLED_OFF.test(status);
}

const isLiveStatus = (status: string) => /progress|half/i.test(status);

/** Far enough either way to reach across a winter break. */
async function fetchLeagueMatches(slug: LeagueSlug): Promise<LeagueMatches> {
  return cached(`matches:${slug}`, getCacheTTL(), async () => {
    const now = new Date();
    const matches = await fetchMatchesForDateRange(slug, addDays(now, -60), addDays(now, 24));
    const recent = matches
      .filter(m => isCompletedStatus(m.status))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const upcoming = matches
      .filter(m => isUpcomingStatus(m.status))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const live = matches.filter(m => isLiveStatus(m.status));
    return { recent, live, upcoming };
  });
}

function applyRecentForm(standings: StandingEntry[], recentMatches: Match[]): void {
  for (const team of standings) {
    const teamMatches = recentMatches
      .filter(m => m.homeTeam.id === team.teamId || m.awayTeam.id === team.teamId)
      .filter(m => m.homeTeam.score != null && m.awayTeam.score != null)
      .slice(0, 5);
    if (teamMatches.length === 0) continue;
    team.recentForm = teamMatches.map(m => {
      const isHome = m.homeTeam.id === team.teamId;
      const teamScore = isHome ? (m.homeTeam.score ?? 0) : (m.awayTeam.score ?? 0);
      const oppScore = isHome ? (m.awayTeam.score ?? 0) : (m.homeTeam.score ?? 0);
      if (teamScore > oppScore) return "W";
      if (teamScore < oppScore) return "L";
      return "D";
    }).join("");
  }
}

/** Both chances for every team, or nothing where Kalshi has no usable price. */
export function attachChances(standings: StandingEntry[], odds: LeagueOdds | null): void {
  if (!odds) return;
  for (const team of standings) {
    if (team.confirmed) continue;
    const chance = (entries: LeagueOdds["title"], market: string): Chance | undefined => {
      const entry = findKalshiEntry(team.teamName, entries);
      if (!entry && entries.length > 0) console.warn(`[Kalshi] no ${market} market matched ${team.teamName}`);
      return entry?.chance ?? undefined;
    };
    team.titleChance = chance(odds.title, "title");
    team.relegationChance = chance(odds.relegation, "relegation");
  }
}

const isEuropeanZone = (zone?: string) => /champions|europa|conference/i.test(zone || "");
const isRelegationZone = (zone?: string) => /relegation/i.test(zone || "");
const points = (n: number) => `${n} point${n === 1 ? "" : "s"}`;

// Written by hand, so each one expires: an old note would be false information.
const CONTEXT_NOTES: { slug: LeagueSlug; until: string; teamName: string; column: "points" | "relegation"; text: string; url: string; deducted?: { points: number; on: string } }[] = [
  {
    slug: "eng.1",
    until: "2027-01-20",
    teamName: "Manchester City",
    column: "relegation",
    // Read on 25 December 2026: the appeal hearing is over and the decision is due by 20 January
    text: "Manchester City were found guilty of breaking financial rules and have appealed. As of Dec 25 no punishment was set, but a points deduction is possible.",
    url: "https://www.skysports.com/football/news/13626611/man-city-charges-appeal-hearing-concludes-as-club-awaits-decision-over-premier-league-rule-breaches",
  },
  {
    slug: "fra.1",
    until: "2027-06-30",
    teamName: "Marseille",
    column: "points",
    text: "Marseille were docked one point on Dec 17 for missing financial targets. ESPN's table doesn't show it yet, so their total here is one lower.",
    url: "https://www.espn.com/soccer/story/_/id/50817775/marseille-docked-one-point-financial-watchdog-ruling",
    deducted: { points: 1, on: "2026-12-17" },
  },
];

const activeNotes = (standings: StandingEntry[], slug: LeagueSlug, now: Date) => CONTEXT_NOTES.filter(n =>
  n.slug === slug && now < new Date(n.until) &&
  // A deduction's note goes away once the table's points no longer add up to wins and draws alone
  standings.some(t => t.teamName === n.teamName && (!n.deducted || t.points === t.wins * 3 + t.draws)));

/** The table with point deductions that ESPN hasn't applied. Zones belong to places, not teams. */
export function withDeductions(standings: StandingEntry[], slug: LeagueSlug, now = new Date()): StandingEntry[] {
  const notes = activeNotes(standings, slug, now);
  if (!notes.some(n => n.deducted)) return standings;
  const table = standings
    .map(t => {
      const points = t.points - (notes.find(n => n.teamName === t.teamName)?.deducted?.points ?? 0);
      return {
        ...t, points, confirmed: undefined,
        ppg: t.gamesPlayed > 0 ? Math.round((points / t.gamesPlayed) * 100) / 100 : 0,
        maxPossiblePoints: points + (t.gamesRemaining ?? 0) * 3,
      };
    })
    .sort((a, b) => b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor)
    .map((t, i) => ({ ...t, rank: i + 1, zone: standings[i].zone, zoneColor: standings[i].zoneColor }));
  markConfirmed(table, slug);
  return table;
}

/** Points won on the pitch, and what was docked when: a result is explained by the points that counted at the time. */
export function earnedPoints(standings: StandingEntry[], slug: LeagueSlug, now = new Date()) {
  const docked = CONTEXT_NOTES.filter(n => n.slug === slug && n.deducted && now < new Date(n.until));
  const deductions = docked.flatMap(n => standings.filter(t => t.teamName === n.teamName).map(t => ({ teamId: t.teamId, ...n.deducted! })));
  const earned = standings.map(t => (deductions.some(d => d.teamId === t.teamId) ? { ...t, points: t.wins * 3 + t.draws } : t));
  return { standings: earned, deductions };
}

/** Plain statements read straight off the table. */
export function computeInsights(table: StandingEntry[], slug: LeagueSlug, now = new Date()): LeagueInsights {
  if (table.length < 2) return {};
  const standings = withDeductions(table, slug, now);
  const notes = activeNotes(table, slug, now).map(({ teamName, column, text, url }) => ({ teamName, column, text, url }));
  const insights: LeagueInsights = notes.length > 0 ? { notes } : {};
  const [leader, second] = standings;

  const lead = leader.points - second.points;
  const left = leader.gamesRemaining ?? 0;
  if (leader.confirmed === "champions") {
    insights.title = `${leader.teamName} are champions.`;
  } else {
    const gap = lead === 0
      ? `${leader.teamName} and ${second.teamName} are level on points at the top`
      : `${leader.teamName} lead ${second.teamName} by ${points(lead)}`;
    insights.title = lead === 0 ? `${gap}.` : `${gap} with ${left} to play.`;
  }

  // Follow the table's own European places, counted from the top. A cup winner
  // lower down also gets a European label, but isn't the edge of the race.
  const outside = standings.findIndex(t => !isEuropeanZone(t.zone));
  if (outside > 0) {
    const lastIn = standings[outside - 1];
    const firstOut = standings[outside];
    const gap = lastIn.points - firstOut.points;
    insights.europe = gap === 0
      ? `${firstOut.teamName} miss the European places only on tiebreakers.`
      : `${firstOut.teamName} are ${points(gap)} off the European places.`;
  }

  const firstBelow = standings.findIndex(t => isRelegationZone(t.zone));
  if (firstBelow > 0) {
    const safe = standings[firstBelow - 1];
    const below = standings[firstBelow];
    const gap = safe.points - below.points;
    const place = LEAGUES[slug].relegationPlayoff ? "relegation play-off place" : "relegation zone";
    insights.relegation = gap === 0
      ? `${safe.teamName} are out of the ${place} only on tiebreakers.`
      : `${safe.teamName} are ${points(gap)} above the ${place}.`;
  }
  return insights;
}

const tagged = (article: any, type: string, field: string): string[] =>
  (article.categories || []).filter((c: any) => c.type === type && c[field]).map((c: any) => String(c[field]));

export async function fetchNews(slug: LeagueSlug): Promise<Article[]> {
  return cached(`news:${slug}`, 15 * 60 * 1000, async () => {
    try {
      const data = await fetchEspnJSON(`/site/v2/sports/soccer/${slug}/news?limit=40`);
      return (data?.articles || []).map((a: any) => ({
        id: String(a.id || ""),
        headline: a.headline || "",
        description: a.description || "",
        published: a.published || "",
        url: a.links?.web?.href || a.links?.api?.news?.href || "",
        imageUrl: a.images?.[0]?.url || undefined,
        source: "ESPN",
        type: a.type || "Article",
        teamIds: tagged(a, "team", "teamId"),
        eventId: tagged(a, "event", "eventId")[0],
      }));
    } catch (error) {
      console.error(`Error fetching news for ${slug}:`, error);
      return [];
    }
  }, { staleMs: 2 * 60 * 60 * 1000, shouldCache: (articles) => articles.length > 0 });
}

export async function fetchBBCNews(): Promise<Article[]> {
  return cached("bbc-news", 30 * 60 * 1000, async () => {
    try {
      const res = await fetch("https://feeds.bbci.co.uk/sport/football/rss.xml", {
        signal: AbortSignal.timeout(12_000),
      });
      const text = await res.text();

      const articles: Article[] = [];
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(text)) !== null) {
        const item = match[1];
        const getTag = (tag: string): string => {
          const m = item.match(new RegExp(`<${tag}[^>]*>(?:<!\\\[CDATA\\\[)?(.*?)(?:\\\]\\\]>)?</${tag}>`));
          return m ? m[1].trim() : "";
        };

        const mediaUrl = item.match(/url="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|gif|webp))"/)?.[1] || "";

        articles.push({
          id: `bbc-${articles.length}`,
          headline: getTag("title"),
          description: getTag("description"),
          published: getTag("pubDate"),
          url: getTag("link"),
          imageUrl: mediaUrl || undefined,
          source: "BBC Sport",
          type: "Article",
        });
      }

      return articles;
    } catch (error) {
      console.error("Error fetching BBC news:", error);
      return [];
    }
  }, { staleMs: 2 * 60 * 60 * 1000, shouldCache: (articles) => articles.length > 0 });
}

// Competition tracker: find which teams are still active in cup/European competitions
type CompEntry = { slug: string; name: string; shortName: string; stage?: string };

const ALL_COMP_SLUGS = Array.from(new Set([
  ...EURO_COMPS,
  ...Object.values(LEAGUE_CUPS).flat(),
]));

async function fetchAllActiveCompetitions(): Promise<Map<string, CompEntry[]>> {
  const teamComps = new Map<string, CompEntry[]>();
  await Promise.all(ALL_COMP_SLUGS.map(async (compSlug) => {
    const config = COMPETITIONS[compSlug];
    if (!config) return;
    try {
      const [events, ranks] = await Promise.all([
        fetchSeasonEvents(compSlug),
        EURO_COMPS.includes(compSlug) ? fetchLeaguePhaseRanks(compSlug) : undefined,
      ]);
      for (const [teamId, { alive, stage }] of cupStatuses(events, ranks)) {
        if (!alive) continue;
        const entry = { slug: compSlug, name: config.name, shortName: config.shortName, stage };
        teamComps.set(teamId, [...(teamComps.get(teamId) || []), entry]);
      }
    } catch (error) {
      console.error(`Error scanning competition ${compSlug}:`, error);
    }
  }));
  // Competitions finish loading in any order; keep badges in a fixed one
  for (const comps of teamComps.values()) {
    comps.sort((a, b) => ALL_COMP_SLUGS.indexOf(a.slug) - ALL_COMP_SLUGS.indexOf(b.slug));
  }
  return teamComps;
}

/**
 * The table with the time it was read, taken together: a background refresh can replace the cached table while
 * the rest of the page is still being built, and an old table must never pass for a new one.
 */
export function readTimeOf(standings: StandingEntry[], slug: LeagueSlug): number | undefined {
  const entry = peekCache<StandingEntry[]>(`standings:${slug}`);
  return entry?.data === standings ? entry.timestamp : undefined;
}

async function buildLeagueData(slug: LeagueSlug): Promise<LeagueData> {
  const config = LEAGUES[slug];
  const [{ standingsRaw, tableReadAt }, matches, news, activeComps, kalshiOdds] = await Promise.all([
    fetchStandings(slug).then(rows => ({ standingsRaw: rows, tableReadAt: readTimeOf(rows, slug) })),
    fetchLeagueMatches(slug).catch((error): LeagueMatches => {
      console.error(`[ESPN] ${slug} matches unavailable:`, error);
      return { recent: [], live: [], upcoming: [] };
    }),
    fetchNews(slug),
    fetchAllActiveCompetitions(),
    fetchLeagueOdds(slug).catch((error) => {
      console.error(`[Kalshi] ${slug} odds unavailable:`, error);
      return null;
    }),
  ]);

  const standings = standingsRaw.map(s => ({ ...s }));

  for (const team of standings) {
    const comps = activeComps.get(team.teamId);
    if (comps && comps.length > 0) {
      team.activeCompetitions = comps;
    }
  }

  applyRecentForm(standings, matches.recent);

  attachChances(standings, kalshiOdds);

  const [history, priced] = await Promise.all([
    recentHistory(slug),
    withClosingOdds(slug, latestRound(matches.recent, standings.length)),
  ]);
  const oddsById = new Map(priced.map(m => [m.id, m]));
  const recentMatches = matches.recent.map(m => oddsById.get(m.id) ?? m);
  const ranking = {
    slug,
    standings,
    history,
    finished: recentMatches,
    scheduled: matches.upcoming.filter(m => !CALLED_OFF.test(m.status)),
    live: matches.live,
    tableReadAt: tableReadAt ?? 0, // unknown: nothing is claimed about the table
  };
  const shown = withDeductions(standings, slug);
  const latestResults = rankResults({ ...ranking, ...earnedPoints(standings, slug) });
  const next = rankUpcoming({ ...ranking, standings: shown });
  // Called off, but due by the end of the next round: listed last so it doesn't just vanish
  const due = Math.max(0, ...next.map(m => Date.parse(m.date)));
  const calledOff = matches.upcoming.filter(m => CALLED_OFF.test(m.status) && Date.parse(m.date) <= due);
  const iso = (timestamp?: number) => (timestamp ? new Date(timestamp).toISOString() : undefined);

  return {
    slug,
    name: config.name,
    country: config.country,
    flag: config.flag,
    logo: config.logo,
    standings: shown,
    recentMatches,
    upcomingMatches: matches.upcoming,
    latestResults,
    nextMatches: [...matches.live, ...next, ...calledOff],
    changes: tableChanges(shown, history),
    news: rankNews(news, latestResults, next, shown, slug),
    insights: computeInsights(standings, slug),
    tableReadAt: standings.length > 0 ? iso(tableReadAt) : undefined,
    oddsReadAt: kalshiOdds ? iso(leagueOddsReadAt(slug)) : undefined,
  };
}

export async function fetchLeagueData(slug: LeagueSlug): Promise<LeagueData> {
  return cached(`league:${slug}`, getCacheTTL(), () => buildLeagueData(slug), {
    staleMs: 60 * 60 * 1000,
    shouldCache: (data) => data.standings.length > 0,
  });
}

export async function fetchAllLeagues(): Promise<LeagueData[]> {
  const slugs = Object.keys(LEAGUES) as LeagueSlug[];
  const results = await Promise.all(slugs.map(fetchLeagueData));
  return results;
}
