/**
 * Orders the latest results by how much they mattered, and the next matches by what is at stake.
 * No I/O here. The weights are editorial judgment, not fitted to anything.
 */
import { LEAGUES, type LeagueSlug, type Match, type MatchReason, type StandingEntry } from "@shared/schema";
import { chanceMove, type SavedRow } from "./changes";

const HOUR = 60 * 60 * 1000;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const kickoff = (m: Match) => Date.parse(m.date);
const teamIds = (m: Match) => [m.homeTeam.id, m.awayTeam.id];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- Which matches belong to the round ----

/** ESPN gives no round number, so a new batch starts after a quiet day and a half or when a team plays again. */
export function splitBatches(matches: Match[]): Match[][] {
  const batches: Match[][] = [];
  let teams = new Set<string>();
  let last = -Infinity;
  for (const match of [...matches].sort((a, b) => kickoff(a) - kickoff(b))) {
    const repeats = teamIds(match).some(id => teams.has(id));
    if (batches.length === 0 || repeats || kickoff(match) - last > 36 * HOUR) {
      batches.push([]);
      teams = new Set();
    }
    batches[batches.length - 1].push(match);
    teamIds(match).forEach(id => teams.add(id));
    last = kickoff(match);
  }
  return batches;
}

/** Takes batches until one is big enough to be a round, so a lone catch-up game never hides a weekend. */
function takeRound(batches: Match[][], teamCount: number): Match[][] {
  const full = batches.findIndex(b => b.length >= teamCount / 4);
  return full === -1 ? batches : batches.slice(0, full + 1);
}

/** Newest batch first. */
const latestBatches = (finished: Match[], teamCount: number) => takeRound(splitBatches(finished).reverse(), teamCount);
export const latestRound = (finished: Match[], teamCount: number) => latestBatches(finished, teamCount).flat();
export const nextRound = (scheduled: Match[], teamCount: number) => takeRound(splitBatches(scheduled), teamCount).flat();

// ---- The races ----

export interface Row { teamId: string; teamName: string; points: number; left: number; played: number }
interface Edge { key: "title" | "champions" | "europe" | "relegation"; at: number; weight: number; window: number; place: string }

/** The lines that matter: after 1st, the last Champions League place, the last European place and the last safe place. */
export function raceEdges(standings: StandingEntry[], slug: LeagueSlug): Edge[] {
  if (!isWholeTable(standings)) return [];
  const count = (pattern: RegExp) => {
    const end = standings.findIndex(t => !pattern.test(t.zone || ""));
    return end === -1 ? 0 : end;
  };
  const edges: Edge[] = [
    { key: "title", at: 1, weight: 1, window: 10, place: "top" },
    { key: "champions", at: count(/champions/i), weight: 0.7, window: 7, place: "the Champions League places" },
    { key: "europe", at: count(/champions|europa|conference/i), weight: 0.6, window: 7, place: "the European places" },
    {
      key: "relegation", at: standings.findIndex(t => /relegation/i.test(t.zone || "")), weight: 0.9, window: 7,
      place: LEAGUES[slug].relegationPlayoff ? "the bottom three" : "the relegation zone",
    },
  ];
  return edges.filter((e, i) => e.at > 0 && e.at < standings.length && (e.key !== "europe" || e.at !== edges[1].at));
}

const toRow = (t: StandingEntry): Row => ({ teamId: t.teamId, teamName: t.teamName, points: t.points, left: t.gamesRemaining ?? 0, played: t.gamesPlayed });

/** A table with a missing row would put every line in the wrong place. */
export const isWholeTable = (standings: StandingEntry[]) =>
  standings.length >= 18 && new Set(standings.map(t => t.teamId)).size === standings.length && standings.every((t, i) => t.rank === i + 1);

export const currentTable = (standings: StandingEntry[]): Row[] => standings.map(toRow);

/** The table with these results taken back out. Teams level on points keep their order. */
export function tableBefore(after: Row[], results: Match[]): Row[] {
  const rows = after.map(r => ({ ...r }));
  const byId = new Map(rows.map(r => [r.teamId, r]));
  for (const match of results) {
    for (const [team, other] of [[match.homeTeam, match.awayTeam], [match.awayTeam, match.homeTeam]]) {
      const row = byId.get(team.id);
      if (!row || team.score == null || other.score == null) continue;
      row.points -= pointsWon(team.score, other.score);
      row.left += 1;
      row.played -= 1;
    }
  }
  return rows.sort((a, b) => b.points - a.points);
}

const pointsWon = (scored: number, conceded: number) => (scored > conceded ? 3 : scored === conceded ? 1 : 0);

/** Until each team has played this often, everyone is near every line and there is no race to speak of. */
const TOO_EARLY = 5;

/** 0 to 1: how close a team is to a line, shrinking as the games run out. */
function stakeAt(table: Row[], teamId: string, edge: Edge): number {
  const i = table.findIndex(r => r.teamId === teamId);
  if (i === -1 || table[i].left <= 0 || table[i].played < TOO_EARLY) return 0;
  const across = i < edge.at ? table[edge.at] : table[edge.at - 1];
  const window = Math.min(edge.window, 2 * table[i].left + 2);
  return edge.weight * clamp(1 - Math.abs(table[i].points - across.points) / window);
}

export const teamStake = (table: Row[], teamId: string, edges: Edge[]) =>
  Math.max(0, ...edges.map(e => stakeAt(table, teamId, e)));

/** The race both teams are in, by the less involved of the two. */
function sharedRace(table: Row[], match: Match, edges: Edge[]): { edge: Edge; strength: number } | undefined {
  return edges
    .map(edge => ({ edge, strength: Math.min(...teamIds(match).map(id => stakeAt(table, id, edge))) }))
    .filter(r => r.strength > 0)
    .sort((a, b) => b.strength - a.strength)[0];
}

const RIVALS = { title: "Title rivals", champions: "Champions League rivals", europe: "European rivals", relegation: "Relegation rivals" };
const CLOSE = 0.4; // both teams must be this involved to be called rivals

function gapBetween(table: Row[], match: Match): number | undefined {
  const [home, away] = teamIds(match).map(id => table.find(r => r.teamId === id));
  return home && away ? Math.abs(home.points - away.points) : undefined;
}

function rivalText(table: Row[], match: Match, edges: Edge[], tense: "before" | "now"): string | undefined {
  const race = sharedRace(table, match, edges);
  const gap = gapBetween(table, match);
  if (!race || race.strength < CLOSE * race.edge.weight || gap == null) return undefined;
  const apart = gap === 0 ? "level on points" : `${plural(gap, "point")} apart`;
  return `${RIVALS[race.edge.key]}, ${apart}${tense === "before" ? " before this" : ""}`;
}

/** Where the team nearest a line stands, for a coming match between teams in different races. */
function positionText(table: Row[], match: Match, edges: Edge[]): string | undefined {
  const nearest = teamIds(match)
    .flatMap(id => edges.map(edge => ({ id, edge, stake: stakeAt(table, id, edge) })))
    .sort((a, b) => b.stake - a.stake)[0];
  if (!nearest || nearest.stake < CLOSE) return undefined;
  const { edge, id } = nearest;
  const i = table.findIndex(r => r.teamId === id);
  const inside = i < edge.at;
  const gap = Math.abs(table[i].points - table[inside ? edge.at : edge.at - 1].points);
  const name = table[i].teamName;
  if (edge.key === "title") {
    if (gap === 0) return `${name} level on points at the top`;
    return inside ? `${name} lead by ${plural(gap, "point")}` : `${name} ${plural(gap, "point")} off the top`;
  }
  if (edge.key === "relegation") {
    if (gap === 0) return `${name} ${inside ? "out of" : "in"} ${edge.place} on tiebreakers`;
    return inside ? `${name} ${plural(gap, "point")} above ${edge.place}` : `${name} ${plural(gap, "point")} from safety`;
  }
  if (gap === 0) return `${name} ${inside ? "in" : "outside"} ${edge.place} on tiebreakers`;
  return inside ? `${name} in ${edge.place} by ${plural(gap, "point")}` : `${name} ${plural(gap, "point")} off ${edge.place}`;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** How a result moved a team against the line it was closest to, in points before and after. */
function gapReason(match: Match, before: Row[], after: Row[], edges: Edge[], then: string): string | undefined {
  const moves: { stake: number; text: string }[] = [];
  for (const [team, other] of [[match.homeTeam, match.awayTeam], [match.awayTeam, match.homeTeam]]) {
    const won = pointsWon(team.score ?? 0, other.score ?? 0);
    if (won === 1) continue;
    for (const edge of edges) {
      const stake = stakeAt(before, team.id, edge);
      if (stake < CLOSE) continue;
      const side = (table: Row[]) => {
        const i = table.findIndex(r => r.teamId === team.id);
        const inside = i < edge.at;
        return { inside, gap: Math.abs(table[i].points - table[inside ? edge.at : edge.at - 1].points) };
      };
      const [was, is] = [side(before), side(after)];
      if (was.inside !== is.inside) continue; // points alone don't show who was where
      const better = is.inside ? is.gap > was.gap : is.gap < was.gap;
      if (is.gap === was.gap || better !== (won === 3)) continue;
      const line = edge.key === "relegation"
        ? (is.inside ? edge.place : "safety")
        : (is.inside ? ordinal(edge.at + 1) : edge.key === "title" ? "the top" : edge.place);
      const name = team.name;
      const text = is.gap === 0
        ? `${name} now level on points with ${is.inside ? ordinal(edge.at + 1) : ordinal(edge.at)}, ${plural(was.gap, "point")} ${is.inside ? "clear" : "behind"} ${then}`
        : is.inside
          ? `${name} now ${plural(is.gap, "point")} clear of ${line}, ${was.gap} ${then}`
          : `${name} now ${plural(is.gap, "point")} off ${line}, ${was.gap} ${then}`;
      moves.push({ stake, text });
    }
  }
  return moves.sort((a, b) => b.stake - a.stake)[0]?.text;
}

// ---- How surprising ----

/** "a 23% pre-match chance", "an 80% pre-match chance" */
const chance = (pct: number, of = "") => `${/^(8|11$|18$)/.test(String(pct)) ? "an" : "a"} ${pct}% pre-match ${of}chance`;

export interface Surprise { value: number; reason?: string }

/** Undefined without a full set of prices: unknown is not the same as unsurprising. */
export function surprise(match: Match): Surprise | undefined {
  const { odds, homeTeam, awayTeam } = match;
  if (odds?.homePct == null || odds.awayPct == null || odds.drawPct == null) return undefined;
  if (homeTeam.score == null || awayTeam.score == null) return undefined;
  if (homeTeam.score === awayTeam.score) {
    const favorite = odds.homePct >= odds.awayPct ? homeTeam : awayTeam;
    const pct = Math.max(odds.homePct, odds.awayPct);
    return {
      value: 0.7 * clamp((pct - 55) / 35),
      reason: pct >= 65 ? `${favorite.name} held to a draw despite ${chance(pct, "win ")}` : undefined,
    };
  }
  const winner = homeTeam.score > awayTeam.score ? homeTeam : awayTeam;
  const pct = winner === homeTeam ? odds.homePct : odds.awayPct;
  return {
    value: clamp((33 - pct) / 25),
    reason: pct <= 25 ? `${pct <= 20 ? "Shock" : "Surprise"}: ${winner.name} won with ${chance(pct)}` : undefined,
  };
}

// ---- What the results did to the table ----

interface Crossing { weight: number; reason: string }

/** Only moves that points alone prove, because tiebreak rules differ between leagues. */
function crossing(match: Match, before: Row[], now: Row[], edges: Edge[]): Crossing | undefined {
  const found: Crossing[] = [];
  for (const [team, other] of [[match.homeTeam, match.awayTeam], [match.awayTeam, match.homeTeam]]) {
    const won = pointsWon(team.score ?? 0, other.score ?? 0);
    const was = before.findIndex(r => r.teamId === team.id);
    const is = now.findIndex(r => r.teamId === team.id);
    if (was === -1 || is === -1) continue;
    for (const { at, weight, place, key } of edges) {
      const wasOut = was >= at && before[was].points < before[at - 1].points;
      const wasIn = was < at && before[was].points > before[at].points;
      const isOut = is >= at && now[is].points < now[at - 1].points;
      const isIn = is < at && now[is].points > now[at].points;
      if (won > 0 && wasOut && isIn) {
        found.push({
          weight,
          reason: key === "title" ? `${team.name} went top` : key === "relegation" ? `${team.name} climbed out of ${place}` : `${team.name} moved into ${place}`,
        });
      } else if (won < 3 && wasIn && isOut) {
        found.push({
          weight,
          reason: key === "title" ? `${team.name} lost top spot` : key === "relegation" ? `${team.name} dropped into ${place}` : `${team.name} dropped out of ${place}`,
        });
      }
    }
  }
  return found.sort((a, b) => b.weight - a.weight)[0];
}

/** What the leader's result did to the lead, when the same team led before and after. */
/** Only for a round everyone has played: before that, the chasers may have a game in hand. */
function leadReason(match: Match, before: Row[], now: Row[]): string | undefined {
  const leader = now[0];
  if (now.length < 2 || !before[0] || before[0].teamId !== leader.teamId || !teamIds(match).includes(leader.teamId)) return undefined;
  const lead = now[0].points - now[1].points;
  const was = before[0].points - before[1].points;
  if (lead === 0 || was === 0 || lead > 10) return undefined;
  const team = match.homeTeam.id === leader.teamId ? match.homeTeam : match.awayTeam;
  const other = team === match.homeTeam ? match.awayTeam : match.homeTeam;
  const won = pointsWon(team.score ?? 0, other.score ?? 0);
  if (lead > was && won === 3) return `${team.name}'s lead grew from ${was} to ${plural(lead, "point")} over the round`;
  if (lead < was && won < 3) return `${team.name}'s lead cut from ${was} to ${plural(lead, "point")} over the round`;
  if (lead === was) return `${team.name} ended the round ${plural(lead, "point")} clear`;
  return undefined;
}

// ---- Moves in the saved chances ----

interface ChanceShift { size: number; points: number; reason: string }

const dayLabel = (day: string) =>
  new Date(day).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * The biggest chance move across this match, from the last reading before kickoff to now. It needs this to be the
 * team's only game in between, and the team to be near that line in the table: Man City's relegation
 * price is about a legal case, not results. A move that points the other way from the result had another cause.
 */
function chanceShift(match: Match, standings: StandingEntry[], before: Row[], edges: Edge[], history: SavedRow[]): ChanceShift | undefined {
  const shifts: ChanceShift[] = [];
  const { homeTeam, awayTeam } = match;
  for (const [team, other] of [[homeTeam, awayTeam], [awayTeam, homeTeam]]) {
    const id = team.id;
    const won = pointsWon(team.score!, other.score!);
    if (won === 1) continue; // a draw can help or hurt
    const now = standings.find(t => t.teamId === id);
    const saved = history
      .filter(r => r.teamId === id && r.oddsReadAt && new Date(r.oddsReadAt).getTime() < kickoff(match))
      .sort((a, b) => a.day.localeCompare(b.day)).pop();
    if (!now || !saved || saved.gamesPlayed !== now.gamesPlayed - 1) continue;
    for (const [key, chance, pct, label] of [
      ["title", now.titleChance, saved.titlePct, saved.titleLabel],
      ["relegation", now.relegationChance, saved.relegationPct, saved.relegationLabel],
    ] as const) {
      const edge = edges.find(e => e.key === key);
      const move = chanceMove(chance, pct, label);
      if (!edge || !move?.points || stakeAt(before, id, edge) === 0) continue;
      if (move.up === (key === "title") !== (won === 3)) continue;
      shifts.push({
        size: clamp(move.points / 15),
        points: move.points,
        reason: `${now.teamName} ${key} chance ${move.up ? "up" : "down"} ${plural(move.points, "percentage point")} since ${dayLabel(saved.day)}`,
      });
    }
  }
  return shifts.sort((a, b) => b.points - a.points)[0];
}

// ---- The scores ----

/**
 * Rough chances for a match without prices, from each team's points per game before it. Fitted to 88
 * DraftKings prices from December 2026; the favorite's share is typically within 11 points of theirs.
 * Used only to place the match in the list, never shown.
 */
export function estimatedChances(match: Match, before: Row[]): { home: number; draw: number; away: number } {
  const [home, away] = teamIds(match).map(id => {
    const row = before.find(r => r.teamId === id);
    return row && row.played > 0 ? row.points / row.played : 1.3;
  });
  const draw = 0.25;
  const share = 1 / (1 + Math.exp(-(0.32 + 1.2 * (home - away))));
  return { home: (1 - draw) * share, draw, away: (1 - draw) * (1 - share) };
}

const RESULTS_WITH_REASON = 5;
/** Worth saying however low a result ranks. The rest only explain the top few. */
const STANDS_ALONE: MatchReason["kind"][] = ["surprise", "table", "chance"];
/** Kickoff to final whistle, plus time for ESPN's table to catch up. */
const TABLE_LAG = 2.25 * HOUR;

export interface RankInput {
  slug: LeagueSlug;
  standings: StandingEntry[];
  finished: Match[];
  scheduled: Match[];
  history?: SavedRow[];
  tableReadAt?: number;
  /** Points taken off, and when. The table given here must not include them. */
  deductions?: { teamId: string; points: number; on: string }[];
  /** Matches under way: the table may already have one that ended since the match list was read. */
  live?: Match[];
}

const hasScore = (m: Match) => m.homeTeam.score != null && m.awayTeam.score != null;

function drama(match: Match): number {
  const margin = Math.abs((match.homeTeam.score ?? 0) - (match.awayTeam.score ?? 0));
  const goals = (match.homeTeam.score ?? 0) + (match.awayTeam.score ?? 0);
  const late = match.lateGoal ? (match.lateGoal.kind === "winner" ? 1 : 0.7) : 0;
  return Math.max(late, margin >= 5 ? 1 : margin === 4 ? 0.7 : 0, goals >= 7 ? 0.7 : 0);
}

export function rankResults({ slug, standings, finished, scheduled = [], live = [], deductions = [], history = [], tableReadAt }: RankInput): Match[] {
  const edges = raceEdges(standings, slug);
  let after = currentTable(standings);
  // Just after full time ESPN's table may or may not have the result. Until that is settled, no table built
  // from it can be trusted, for this batch or the ones before it
  const listed = (m: Match) => teamIds(m).every(id => standings.some(t => t.teamId === id));
  const settled = (m: Match) => hasScore(m) && listed(m) && (tableReadAt == null || kickoff(m) + TABLE_LAG <= tableReadAt);
  const maybeOver = (m: Match) => tableReadAt != null && tableReadAt - kickoff(m) > 1.6 * HOUR && tableReadAt - kickoff(m) < 4 * HOUR;
  let sure = isWholeTable(standings) && ![...live, ...scheduled].some(maybeOver);
  const scored = latestBatches(finished, standings.length).flatMap((batch, i) => {
    // Each batch is taken out of the table left by the one after it, so no result gets credit for another's
    const counted = batch.filter(settled);
    sure &&= counted.length === batch.length;
    const before = tableBefore(after, counted);
    // Points docked later don't change what this batch's matches were played for
    const start = Math.min(...batch.map(kickoff));
    const docked = (rows: Row[]) => {
      const off = (r: Row) => deductions.filter(d => d.teamId === r.teamId && Date.parse(d.on) < start).reduce((n, d) => n + d.points, 0);
      return rows.map(r => ({ ...r, points: r.points - off(r) })).sort((a, b) => b.points - a.points);
    };
    // "Ended the round 8 clear" would argue with a table that has since lost points at the top
    const dockedSince = deductions.some(d => Date.parse(d.on) >= start && after.slice(0, 2).some(r => r.teamId === d.teamId));
    const tables = { before: docked(before), after: docked(after) };
    after = before;
    // Where a team stands "now" is only true of the newest batch
    const claims = { sure, newest: i === 0, whole: batch.length * 2 === standings.length, dockedSince };
    return batch.map(match => ({ ...scoreResult(match, tables, edges, claims, standings, history), age: i }));
  });

  // A new round leads from its first finished match, and is ranked within itself
  return scored
    .sort((a, b) => a.age - b.age || b.score - a.score || kickoff(b.match) - kickoff(a.match) || a.match.id.localeCompare(b.match.id))
    .map(({ match, score, reason, age }, i) => ({
      ...match,
      earlierRound: age > 0 || undefined,
      importance: Math.round(score * 10) / 10,
      reason: i < RESULTS_WITH_REASON || (reason && STANDS_ALONE.includes(reason.kind)) ? reason : undefined,
    }));
}

/** `sure` is false when the table may not match the results: nothing is then said about the table. */
function scoreResult(match: Match, { before, after }: { before: Row[]; after: Row[] }, edges: Edge[], { sure, newest, whole, dockedSince }: { sure: boolean; newest: boolean; whole: boolean; dockedSince: boolean }, standings: StandingEntry[], history: SavedRow[]) {
  if (!hasScore(match)) return { match, score: 0, reason: undefined };
  const { homeTeam, awayTeam } = match;
  const priced = surprise(match);
  const guess = estimatedChances(match, before);
  const p = priced ? { home: match.odds!.homePct! / 100, draw: match.odds!.drawPct! / 100, away: match.odds!.awayPct! / 100 } : guess;
  // Guesses count for less, so a match without prices can't lead the list on one
  const guessed = () => surprise({ ...match, odds: { homePct: guess.home * 100, drawPct: guess.draw * 100, awayPct: guess.away * 100 } })?.value ?? 0;
  const surprised = priced?.value ?? guessed() / 3;

  const [homeStake, awayStake] = teamIds(match).map(id => teamStake(before, id, edges));
  const swing = (won: number, win: number) => Math.abs(won - (3 * win + p.draw)) / 3;
  const effects = [
    homeStake * swing(pointsWon(homeTeam.score!, awayTeam.score!), p.home),
    awayStake * swing(pointsWon(awayTeam.score!, homeTeam.score!), p.away),
  ].sort((a, b) => b - a);
  const crossed = sure ? crossing(match, before, after, edges) : undefined;
  const shift = sure ? chanceShift(match, standings, before, edges, history) : undefined;

  const score =
    35 * surprised +
    (priced ? 25 : 18) * (0.7 * effects[0] + 0.3 * effects[1]) +
    15 * Math.max(homeStake, awayStake) +
    10 * (crossed?.weight ?? 0) +
    8 * (sharedRace(before, match, edges)?.strength ?? 0) +
    7 * drama(match) +
    5 * (shift?.size ?? 0);

  // "Winner at 89'" beside a 4-1 score reads like a mistake
  const runaway = Math.abs(homeTeam.score! - awayTeam.score!) > 1;
  const late = match.lateGoal && `${match.lateGoal.kind === "equalizer" ? "Equalizer at" : runaway ? "Level until" : "Winner at"} ${match.lateGoal.clock}`;
  const rivals = sure ? rivalText(before, match, edges, "before") : undefined;
  const gap = sure && newest ? gapReason(match, before, after, edges, whole ? "before the round" : "before") : undefined;
  const reason = [
    optional("surprise", priced?.reason),
    optional("table", crossed?.reason),
    optional("chance", shift && shift.points >= 5 ? shift.reason : undefined),
    optional("table", sure && whole && !dockedSince ? leadReason(match, before, after) : undefined),
    optional("late", late && [late, rivals ?? gap].filter(Boolean).join(". ")),
    optional("rivals", rivals),
    optional("position", gap),
  ].find(Boolean);
  return { match, score, reason };
}

const optional = (kind: MatchReason["kind"], text?: string): MatchReason | undefined => (text ? { kind, text } : undefined);

/** The next round, by what is at stake. Odds play no part: a likely win can still decide a title. */
export function rankUpcoming({ slug, standings, scheduled }: RankInput): Match[] {
  const edges = raceEdges(standings, slug);
  const table = currentTable(standings);
  return nextRound(scheduled, standings.length)
    .map(match => {
      const [low, high] = teamIds(match).map(id => teamStake(table, id, edges)).sort((a, b) => a - b);
      const score = 45 * high + 20 * low + 35 * (sharedRace(table, match, edges)?.strength ?? 0);
      return { match, score, reason: optional("rivals", rivalText(table, match, edges, "now")) ?? optional("position", positionText(table, match, edges)) };
    })
    .sort((a, b) => b.score - a.score || kickoff(a.match) - kickoff(b.match) || a.match.id.localeCompare(b.match.id))
    .map(({ match, score, reason }, i) => ({
      ...match,
      importance: Math.round(score * 10) / 10,
      reason: i < RESULTS_WITH_REASON ? reason : undefined,
    }));
}

/** The goal that settled a match late on, if it came from the 85th minute. */
export function lateGoal(details: any[] | undefined, homeId: string, homeScore: number, awayScore: number): Match["lateGoal"] {
  let home = 0;
  let away = 0;
  let decider: any;
  for (const goal of (details || []).filter(d => d?.scoringPlay && !d.shootout)) {
    const wasLevel = home === away;
    // ESPN credits an own goal to the team it counts for
    if (goal.team?.id === homeId) home++;
    else away++;
    if (home === away || wasLevel) decider = goal; // the last one is where the result was settled, whatever followed
  }
  // Goals that don't add up to the score can't say which one settled it
  if (home !== homeScore || away !== awayScore || !decider) return undefined;
  const clock = String(decider.clock?.displayValue || "").replace("'+", "+"); // "90'+4'" reads better as "90+4'"
  if (!(parseInt(clock, 10) >= 85)) return undefined;
  return { kind: homeScore === awayScore ? "equalizer" : "winner", clock };
}
