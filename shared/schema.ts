import { z } from "zod";

// Competition definitions for cups and European tournaments
export const COMPETITIONS: Record<string, { name: string; shortName: string; emoji: string; type: "domestic_cup" | "european"; country?: string }> = {
  "eng.fa": { name: "FA Cup", shortName: "FA", emoji: "🏆", type: "domestic_cup", country: "England" },
  "eng.league_cup": { name: "Carabao Cup", shortName: "CC", emoji: "🏆", type: "domestic_cup", country: "England" },
  "ger.dfb_pokal": { name: "DFB-Pokal", shortName: "DFB", emoji: "🏆", type: "domestic_cup", country: "Germany" },
  "ita.coppa_italia": { name: "Coppa Italia", shortName: "CI", emoji: "🏆", type: "domestic_cup", country: "Italy" },
  "esp.copa_del_rey": { name: "Copa del Rey", shortName: "CdR", emoji: "🏆", type: "domestic_cup", country: "Spain" },
  "fra.coupe_de_france": { name: "Coupe de France", shortName: "CdF", emoji: "🏆", type: "domestic_cup", country: "France" },
  "uefa.champions": { name: "Champions League", shortName: "UCL", emoji: "⭐", type: "european" },
  "uefa.europa": { name: "Europa League", shortName: "UEL", emoji: "🟠", type: "european" },
  "uefa.europa.conf": { name: "Conference League", shortName: "UECL", emoji: "🟢", type: "european" },
};

// Map league slugs to their domestic cup slugs
export const LEAGUE_CUPS: Record<string, string[]> = {
  "eng.1": ["eng.fa", "eng.league_cup"],
  "ger.1": ["ger.dfb_pokal"],
  "ita.1": ["ita.coppa_italia"],
  "esp.1": ["esp.copa_del_rey"],
  "fra.1": ["fra.coupe_de_france"],
};

// European competition slugs
export const EURO_COMPS = ["uefa.champions", "uefa.europa", "uefa.europa.conf"];

// League configuration
export const LEAGUES = {
  "eng.1": { name: "Premier League", country: "England", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", color: "#3d195b", relegationSpots: 3, relegationPlayoff: false, totalGames: 38, logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/23.png" },
  "ger.1": { name: "Bundesliga", country: "Germany", flag: "🇩🇪", color: "#d3010c", relegationSpots: 2, relegationPlayoff: true, totalGames: 34, logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/10.png" },
  "ita.1": { name: "Serie A", country: "Italy", flag: "🇮🇹", color: "#024494", relegationSpots: 3, relegationPlayoff: false, totalGames: 38, logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/12.png" },
  "esp.1": { name: "La Liga", country: "Spain", flag: "🇪🇸", color: "#ee8707", relegationSpots: 3, relegationPlayoff: false, totalGames: 38, logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/15.png" },
  "fra.1": { name: "Ligue 1", country: "France", flag: "🇫🇷", color: "#091c3e", relegationSpots: 2, relegationPlayoff: true, totalGames: 34, logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/9.png" },
} as const;

export type LeagueSlug = keyof typeof LEAGUES;

export const leagueSlugs = Object.keys(LEAGUES) as LeagueSlug[];

// One source's reading of how likely something is
export const chanceSchema = z.object({
  pct: z.number(), // 0-100, full precision
  label: z.string(), // what to show: "79%", "<1%", "<4%"
  upperBound: z.boolean().optional(), // the source only supports "less than"
  thin: z.boolean().optional(), // few trades or a wide spread behind it
});

export type Chance = z.infer<typeof chanceSchema>;

// Standing entry
export const standingEntrySchema = z.object({
  rank: z.number(),
  teamId: z.string(),
  teamName: z.string(),
  teamAbbreviation: z.string(),
  teamLogo: z.string(),
  gamesPlayed: z.number(),
  wins: z.number(),
  draws: z.number(),
  losses: z.number(),
  goalsFor: z.number(),
  goalsAgainst: z.number(),
  goalDifference: z.number(),
  points: z.number(),
  form: z.string().optional(), // W-D-L record like "21-7-3"
  recentForm: z.string().optional(), // Last 5 results like "WDLWW"
  zone: z.string().optional(),
  zoneColor: z.string().optional(),
  gamesRemaining: z.number().optional(),
  ppg: z.number().optional(), // points per game
  maxPossiblePoints: z.number().optional(), // theoretical max
  titleChance: chanceSchema.optional(), // absent = no reliable number
  relegationChance: chanceSchema.optional(),
  confirmed: z.enum(["champions", "relegated"]).optional(), // mathematically certain
  activeCompetitions: z.array(z.object({
    slug: z.string(),
    name: z.string(),
    shortName: z.string(),
    stage: z.string().optional(), // "Round of 16", "Quarterfinals", etc.
  })).optional(),
});

export type StandingEntry = z.infer<typeof standingEntrySchema>;

// Match odds
export const matchOddsSchema = z.object({
  homeMoneyline: z.string().optional(), // American odds like "+215"
  awayMoneyline: z.string().optional(),
  drawMoneyline: z.string().optional(),
  homeSpread: z.string().optional(),
  awaySpread: z.string().optional(),
  overUnder: z.number().optional(),
  favorite: z.string().optional(), // "home", "away", "toss-up"
  provider: z.string().optional(),
  homePct: z.number().optional(), // win chance in normal time, bookmaker margin removed
  drawPct: z.number().optional(),
  awayPct: z.number().optional(),
  details: z.string().optional(), // ESPN summary like "LIV +110"
});

export type MatchOdds = z.infer<typeof matchOddsSchema>;

// Why a match is ranked where it is, built only from data
export const matchReasonSchema = z.object({
  kind: z.enum(["surprise", "table", "chance", "late", "rivals", "position"]),
  text: z.string(),
});

export type MatchReason = z.infer<typeof matchReasonSchema>;

// Match/fixture
export const matchSchema = z.object({
  id: z.string(),
  date: z.string(),
  status: z.string(),
  statusDetail: z.string().optional(),
  homeTeam: z.object({
    id: z.string(),
    name: z.string(),
    abbreviation: z.string(),
    logo: z.string(),
    score: z.number().nullable(),
    form: z.string().optional(), // WDLWW for this team
    rank: z.number().optional(),
  }),
  awayTeam: z.object({
    id: z.string(),
    name: z.string(),
    abbreviation: z.string(),
    logo: z.string(),
    score: z.number().nullable(),
    form: z.string().optional(),
    rank: z.number().optional(),
  }),
  odds: matchOddsSchema.optional(),
  timeTbc: z.boolean().optional(), // the date is set but the kickoff time is a placeholder
  lateGoal: z.object({ kind: z.enum(["winner", "equalizer"]), clock: z.string() }).optional(), // from the 85th minute
  importance: z.number().optional(), // ranking score, only comparable within one list
  earlierRound: z.boolean().optional(), // listed with the latest results, but from before the newest round
  reason: matchReasonSchema.optional(),
});

export type Match = z.infer<typeof matchSchema>;

// News article
export const articleSchema = z.object({
  id: z.string(),
  headline: z.string(),
  description: z.string(),
  published: z.string(),
  url: z.string(),
  imageUrl: z.string().optional(),
  source: z.string(),
  type: z.string(),
  teamIds: z.array(z.string()).optional(),
  eventId: z.string().optional(), // the match a story is about
});

export type Article = z.infer<typeof articleSchema>;

/** Stories shown per league on the main page. */
export const HEADLINES = 6;

// Plain facts worked out from the table
export const leagueInsightsSchema = z.object({
  title: z.string().optional(),
  europe: z.string().optional(),
  relegation: z.string().optional(),
  notes: z.array(z.object({ teamName: z.string(), column: z.enum(["points", "relegation"]), text: z.string(), url: z.string(), byAi: z.boolean().optional() })).optional(), // context the numbers can't show, e.g. a pending ruling
});

export type LeagueInsights = z.infer<typeof leagueInsightsSchema>;

// How far a chance moved since the comparison day
export const chanceMoveSchema = z.object({
  was: z.string(), // the figure shown that day: "42%", "<4%"
  up: z.boolean(),
  points: z.number().optional(), // absent when either figure is only a limit
});

export type ChanceMove = z.infer<typeof chanceMoveSchema>;

export const teamChangeSchema = z.object({
  wasRank: z.number().optional(), // absent = same place
  title: chanceMoveSchema.optional(),
  relegation: chanceMoveSchema.optional(),
});

export type TeamChange = z.infer<typeof teamChangeSchema>;

// Moves in the table since a saved day, usually a week ago
export const tableChangesSchema = z.object({
  since: z.string(), // the saved day, e.g. "2026-12-26"
  daysAgo: z.number(),
  teams: z.record(teamChangeSchema), // by team ID; a team without a saved row is left out
});

export type TableChanges = z.infer<typeof tableChangesSchema>;

// Full league data response
export const leagueDataSchema = z.object({
  slug: z.string(),
  name: z.string(),
  country: z.string(),
  flag: z.string(),
  logo: z.string().optional(),
  standings: z.array(standingEntrySchema),
  recentMatches: z.array(matchSchema),
  upcomingMatches: z.array(matchSchema),
  latestResults: z.array(matchSchema), // the latest round, most important first
  nextMatches: z.array(matchSchema), // live games and the next round in kickoff order
  changes: tableChangesSchema.optional(), // absent = no saved day to compare with
  news: z.array(articleSchema), // most relevant to results and races first
  insights: leagueInsightsSchema,
  fixturesReadAt: z.string().optional(), // when the scoreboard was fetched
  tableReadAt: z.string().optional(), // when each source was actually read
  oddsReadAt: z.string().optional(),
});

export type LeagueData = z.infer<typeof leagueDataSchema>;

// Dashboard overview (all leagues)
export const dashboardSchema = z.object({
  leagues: z.array(leagueDataSchema),
  lastUpdated: z.string().optional(), // oldest table shown
});

export type DashboardData = z.infer<typeof dashboardSchema>;

// ---- European Cup Types ----

// A team in a knockout tie
export const cupTeamSchema = z.object({
  id: z.string(),
  name: z.string(),
  abbreviation: z.string(),
  logo: z.string(),
  seed: z.number().optional(),
});

export type CupTeam = z.infer<typeof cupTeamSchema>;

// A single match (leg) in a knockout tie
export const cupMatchSchema = z.object({
  id: z.string(),
  date: z.string(),
  timeTbc: z.boolean().optional(),
  status: z.string(), // STATUS_FULL_TIME, STATUS_SCHEDULED, STATUS_IN_PROGRESS, etc.
  statusDetail: z.string().optional(),
  homeTeam: cupTeamSchema.extend({ score: z.number().nullable() }),
  awayTeam: cupTeamSchema.extend({ score: z.number().nullable() }),
  leg: z.string().optional(), // "1st Leg", "2nd Leg", or empty for single-leg
  odds: matchOddsSchema.optional(),
});

export type CupMatch = z.infer<typeof cupMatchSchema>;

// A knockout tie (two legs or single match)
export const cupTieSchema = z.object({
  team1: cupTeamSchema,
  team2: cupTeamSchema,
  matches: z.array(cupMatchSchema),
  aggregateScore: z.string().optional(), // "3-1", "Tied 2-2"
  aggregateNote: z.string().optional(), // "Arsenal advance 3-1 on aggregate"
  winner: z.string().optional(), // team ID of winner, if decided
  isComplete: z.boolean(),
  team1AdvanceOdds: z.number().optional(), // Kalshi % to go through, only from a market on this tie
  team2AdvanceOdds: z.number().optional(),
});

export type CupTie = z.infer<typeof cupTieSchema>;

// A round in the knockout bracket
export const cupRoundSchema = z.object({
  name: z.string(), // "Round of 16", "Quarter-finals", "Semi-finals", "Final"
  ties: z.array(cupTieSchema),
  isCurrent: z.boolean(), // is this the active round?
});

export type CupRound = z.infer<typeof cupRoundSchema>;

// Tournament favorites ranking
export const cupFavoriteSchema = z.object({
  team: cupTeamSchema,
  chance: chanceSchema.optional(), // absent = no reliable number
  isEliminated: z.boolean(),
  eliminatedBy: z.string().optional(), // team name that knocked them out
});

export type CupFavorite = z.infer<typeof cupFavoriteSchema>;

export const cupStandingRowSchema = z.object({
  rank: z.number(),
  recentForm: z.string().optional(), // Last five league-phase results, newest first
  team: cupTeamSchema,
  gamesPlayed: z.number(),
  wins: z.number(),
  draws: z.number(),
  losses: z.number(),
  goalsFor: z.number(),
  goalsAgainst: z.number(),
  goalDifference: z.number(),
  points: z.number(),
  zone: z.string().optional(),
  zoneColor: z.string().optional(),
});

export type CupStandingRow = z.infer<typeof cupStandingRowSchema>;

export const cupGroupTableSchema = z.object({
  name: z.string(),
  standings: z.array(cupStandingRowSchema),
});

export type CupGroupTable = z.infer<typeof cupGroupTableSchema>;

export const cupLeaguePhaseSchema = z.object({
  label: z.string(), // "League Phase" | "Group Stage"
  tables: z.array(cupGroupTableSchema),
  recentMatches: z.array(cupMatchSchema),
  upcomingMatches: z.array(cupMatchSchema),
});

export type CupLeaguePhase = z.infer<typeof cupLeaguePhaseSchema>;

// Full European cup data
export const europeanCupDataSchema = z.object({
  slug: z.string(), // "uefa.champions", "uefa.europa", "uefa.europa.conf"
  name: z.string(),
  shortName: z.string(),
  logo: z.string().optional(),
  seasonLabel: z.string().optional(),
  currentRound: z.string(), // "League Phase", "Round of 16", etc.
  phase: z.enum(["qualifying", "league", "knockout"]).optional(),
  rounds: z.array(cupRoundSchema),
  leaguePhase: cupLeaguePhaseSchema.optional(),
  favorites: z.array(cupFavoriteSchema),
  lastUpdated: z.string(), // when the fixtures were read
});

export type EuropeanCupData = z.infer<typeof europeanCupDataSchema>;

// Domestic cup match (simpler than European ties)
export const domesticCupMatchSchema = z.object({
  id: z.string(),
  date: z.string(),
  timeTbc: z.boolean().optional(),
  status: z.string(), // ESPN status type
  statusText: z.string(), // Human readable: "Full Time", "Scheduled", etc.
  homeTeam: z.object({
    id: z.string(),
    name: z.string(),
    abbreviation: z.string(),
    logo: z.string(),
    score: z.number().nullable(),
    winner: z.boolean(),
    penaltyScore: z.number().nullable().optional(),
  }),
  awayTeam: z.object({
    id: z.string(),
    name: z.string(),
    abbreviation: z.string(),
    logo: z.string(),
    score: z.number().nullable(),
    winner: z.boolean(),
    penaltyScore: z.number().nullable().optional(),
  }),
  note: z.string().optional(), // e.g. "advances 5-3 on penalties"
  round: z.string().optional(), // e.g. "Quarter-Final"
  odds: matchOddsSchema.optional(), // bookmaker odds for this match
});

export type DomesticCupMatch = z.infer<typeof domesticCupMatchSchema>;

// Domestic cup tournament favorite
export const domesticCupFavoriteSchema = z.object({
  teamName: z.string(),
  teamLogo: z.string().optional(),
  chance: chanceSchema.optional(), // absent = no reliable number
  isEliminated: z.boolean(),
});

export type DomesticCupFavorite = z.infer<typeof domesticCupFavoriteSchema>;

// Full domestic cup data
export const domesticCupDataSchema = z.object({
  slug: z.string(),
  name: z.string(),
  shortName: z.string(),
  country: z.string(),
  countryFlag: z.string(),
  logo: z.string(),
  seasonLabel: z.string().optional(),
  currentRound: z.string(),
  recentResults: z.array(domesticCupMatchSchema), // completed matches in current/recent round
  upcomingMatches: z.array(domesticCupMatchSchema), // scheduled future matches
  favorites: z.array(domesticCupFavoriteSchema).optional(), // tournament winner odds
  lastUpdated: z.string(),
});

export type DomesticCupData = z.infer<typeof domesticCupDataSchema>;

// European cup config
export const EURO_CUP_CONFIG: Record<string, { name: string; shortName: string; espnSlug: string; kalshiTicker: string; color: string; icon: string; logo: string }> = {
  "uefa.champions": { name: "Champions League", shortName: "UCL", espnSlug: "uefa.champions", kalshiTicker: "KXUCL", color: "#1a56db", icon: "⭐", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2.png" },
  "uefa.europa": { name: "Europa League", shortName: "UEL", espnSlug: "uefa.europa", kalshiTicker: "KXUEL", color: "#ea580c", icon: "🟠", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2310.png" },
  "uefa.europa.conf": { name: "Conference League", shortName: "UECL", espnSlug: "uefa.europa.conf", kalshiTicker: "KXUECL", color: "#16a34a", icon: "🟢", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/20296.png" },
};

// Domestic cup config
export const DOMESTIC_CUP_CONFIG: Record<string, { name: string; shortName: string; espnSlug: string; country: string; countryFlag: string; leagueSlug: string; logo: string; kalshiTicker?: string }> = {
  "eng.fa": { name: "FA Cup", shortName: "FA", espnSlug: "eng.fa", country: "England", countryFlag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", leagueSlug: "eng.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/40.png", kalshiTicker: "KXFACUP" },
  "eng.league_cup": { name: "Carabao Cup", shortName: "CC", espnSlug: "eng.league_cup", country: "England", countryFlag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", leagueSlug: "eng.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/41.png", kalshiTicker: "KXEFLCUP" },
  "ger.dfb_pokal": { name: "DFB-Pokal", shortName: "DFB", espnSlug: "ger.dfb_pokal", country: "Germany", countryFlag: "🇩🇪", leagueSlug: "ger.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2061.png", kalshiTicker: "KXDFBPOKAL" },
  "ita.coppa_italia": { name: "Coppa Italia", shortName: "CI", espnSlug: "ita.coppa_italia", country: "Italy", countryFlag: "🇮🇹", leagueSlug: "ita.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500/2192.png", kalshiTicker: "KXCOPPAITALIA" },
  "esp.copa_del_rey": { name: "Copa del Rey", shortName: "CdR", espnSlug: "esp.copa_del_rey", country: "Spain", countryFlag: "🇪🇸", leagueSlug: "esp.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/80.png", kalshiTicker: "KXCOPADELREY" },
  "fra.coupe_de_france": { name: "Coupe de France", shortName: "CdF", espnSlug: "fra.coupe_de_france", country: "France", countryFlag: "🇫🇷", leagueSlug: "fra.1", logo: "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/182.png", kalshiTicker: "KXCOUPEDEFRANCE" },
};

/** Written updates that follow a set of games, keyed by competition slug. */
export const UPDATE_KINDS = ["title", "europe", "relegation", "surprise", "goals", "red_card", "injury", "chances", "news"] as const;
export type UpdateKind = (typeof UPDATE_KINDS)[number];

export interface UpdateItem {
  kind?: UpdateKind;
  lead?: string; // a few words shown in bold
  text: string;
  sourceUrl?: string; // absent = taken from the results, table and chances shown on the site
}

export interface SiteUpdate {
  headline: string;
  items: UpdateItem[];
  publishedAt: string;
  games: number;
}

export interface SiteUpdates {
  updates: Record<string, SiteUpdate>;
  next: Record<string, string>; // when the next one is due
}

export type CompetitionChanges = Record<string, { fixtures?: number; news?: number; update?: number }>;

export interface CupSchedule {
  results: DomesticCupMatch[];
  fixtures: DomesticCupMatch[];
  readAt: string;
}
