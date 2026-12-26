/** Runs written updates after sets of games, and serves the saved ones. */
import { desc, gte, sql } from "drizzle-orm";
import { EURO_CUP_CONFIG, LEAGUES, leagueSlugs, type LeagueSlug, type SiteUpdate, type SiteUpdates, type UpdateItem } from "@shared/schema";
import { updatePublished } from "./competition-refresh";
import { cached, forget } from "./cache";
import { siteUpdates } from "./db-schema";
import { fetchLeagueData } from "./espn";
import { fetchEspnJSON } from "./espn-json";
import { fetchEuropeanCupData } from "./european-cups";
import { fetchHistory, getDb, historyEnabled } from "./history";
import { eventRound } from "./cup-events";
import { forgetNotes, reviewNotes, tableLine } from "./notes";
import { scoreboardMonths } from "./season";
import { dueSet, gamesToCover, planSets, type GameSet } from "./update-plan";
import { UPDATE_MODEL, writeUpdate, type UpdateFacts } from "./update-writer";

const DAY = 24 * 60 * 60 * 1000;
const RETRY_AFTER_MIN = 15;
const MAX_ATTEMPTS = 3;
/** Stops a fault from running up the OpenAI bill. A full Saturday needs about 12. */
const MAX_RUNS_PER_DAY = 25;

export const updateScopes = [...leagueSlugs, ...Object.keys(EURO_CUP_CONFIG)];
const isLeague = (scope: string): scope is LeagueSlug => (leagueSlugs as readonly string[]).includes(scope);
const scopeName = (scope: string) => (isLeague(scope) ? LEAGUES[scope].name : EURO_CUP_CONFIG[scope].name);

async function fetchFixtures(scope: string, from: Date, to: Date): Promise<any[]> {
  const pages = await Promise.all(scoreboardMonths(from, to).map(month =>
    fetchEspnJSON(`/site/v2/sports/soccer/${scope}/scoreboard?dates=${month}&limit=300`)));
  const byId = new Map(pages.flatMap(p => p?.events || []).filter(e => e?.id && e.date).map(e => [e.id, e]));
  return Array.from(byId.values());
}

/** This month and next. Re-read through the day because kickoffs move for TV. */
export async function fetchPlan(scope: string, now = new Date()): Promise<GameSet[]> {
  const month = now.toISOString().slice(0, 7);
  return cached(`update-plan:${scope}:${month}`, 6 * 60 * 60 * 1000, async () => {
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0, 23, 59));
    return planSets(scope, await fetchFixtures(scope, new Date(now.getTime() - DAY), end));
  });
}

const savedUpdates = () => cached("updates", 60 * 60 * 1000, () =>
  getDb().select().from(siteUpdates)
    .where(gte(siteUpdates.claimedAt, new Date(Date.now() - 10 * DAY)))
    .orderBy(desc(siteUpdates.lastKickoff)));

export async function fetchUpdates(now = Date.now(), only?: string): Promise<SiteUpdates> {
  const rows = historyEnabled() ? await savedUpdates() : [];
  const updates: Record<string, SiteUpdate> = {};
  for (const r of rows) {
    if (only && r.scope !== only) continue;
    if (updates[r.scope] || !r.headline || !r.items || !r.publishedAt) continue;
    updates[r.scope] = { headline: r.headline, items: r.items, publishedAt: r.publishedAt.toISOString(), games: r.gameIds.length };
  }
  const next: Record<string, string> = {};
  if (schedulerEnabled()) {
    const scopes = only ? [only] : updateScopes;
    const plans = await Promise.allSettled(scopes.map(s => fetchPlan(s)));
    plans.forEach((p, i) => {
      const set = p.status === "fulfilled" ? p.value.find(s => s.dueAt > now) : undefined;
      if (set) next[scopes[i]] = new Date(set.dueAt).toISOString();
    });
  }
  return { updates, next };
}

function gameFacts(event: any): UpdateFacts["games"][number] {
  const comp = event.competitions[0];
  const side = (which: string) => comp.competitors.find((c: any) => c.homeAway === which);
  const [home, away] = [side("home"), side("away")];
  const teamOf = (d: any) => (d.team?.id === home.team.id ? home : away).team.displayName;
  const who = (d: any) => `${d.athletesInvolved?.[0]?.displayName || "Unknown"} (${teamOf(d)}) ${d.clock?.displayValue || ""}`.trim();
  const details: any[] = (comp.details || []).filter((d: any) => !d.shootout);
  const pens = home.shootoutScore != null && away.shootoutScore != null ? ` (${home.shootoutScore}-${away.shootoutScore} on penalties)` : "";
  return {
    date: event.date,
    home: home.team.displayName,
    away: away.team.displayName,
    score: `${home.score}-${away.score}`,
    round: isLeague(event.scope) ? undefined : `${eventRound(event)}${pens}`,
    goals: details.filter(d => d.scoringPlay).map(d => `${who(d)}${d.ownGoal ? " own goal, counted for this team" : d.penaltyKick ? " penalty" : ""}`),
    redCards: details.filter(d => d.redCard).map(who),
    report: comp.headlines?.[0]?.description,
  };
}

async function buildFacts(set: { scope: string }, games: any[]): Promise<UpdateFacts> {
  const facts: UpdateFacts = {
    competition: scopeName(set.scope),
    games: games.map(e => gameFacts({ ...e, scope: set.scope })),
    table: [],
    chances: [],
  };
  if (isLeague(set.scope)) {
    const league = await fetchLeagueData(set.scope);
    facts.table = league.standings.map(t =>
      `${t.rank}. ${t.teamName}, ${t.points} points from ${t.gamesPlayed} games, goal difference ${t.goalDifference}${t.zone ? ` (${t.zone})` : ""}`);
    // Compare with the last reading saved before these games
    const firstDay = new Date(Math.min(...games.map(g => Date.parse(g.date)))).toISOString().slice(0, 10);
    const before = new Map((await fetchHistory(set.scope, 14)).filter(r => r.day <= firstDay).map(r => [r.teamId, r]));
    for (const t of league.standings) {
      const was = before.get(t.teamId);
      // Only moves worth reporting. Today's figures are in the table and would go stale in the text.
      for (const [kind, now, oldPct, oldLabel] of [
        ["title", t.titleChance, was?.titlePct, was?.titleLabel],
        ["relegation", t.relegationChance, was?.relegationPct, was?.relegationLabel],
      ] as const) {
        if (!now || oldPct == null || Math.abs(now.pct - oldPct) < 3) continue;
        facts.chances.push(`${t.teamName} ${kind} chance on the Kalshi market moved from ${oldLabel} on ${was!.day} to ${now.label}`);
      }
    }
  } else {
    const cup = await fetchEuropeanCupData(set.scope);
    facts.table = (cup.leaguePhase?.tables || []).flatMap(t => t.standings.map(r =>
      `${r.rank}. ${r.team.name}, ${r.points} points from ${r.gamesPlayed} games${r.zone ? ` (${r.zone})` : ""}`));
  }
  return facts;
}

/** Reserves a set so two servers can't both pay for it. False if it's taken, done or out of tries. */
async function claim(set: Pick<GameSet, "id" | "scope" | "lastKickoff">, gameIds: string[]): Promise<boolean> {
  const [{ runs }] = await getDb()
    .select({ runs: sql<number>`coalesce(sum(${siteUpdates.attempts}), 0)::int` })
    .from(siteUpdates).where(gte(siteUpdates.claimedAt, new Date(Date.now() - DAY)));
  if (runs >= MAX_RUNS_PER_DAY) {
    console.warn(`[updates] daily limit of ${MAX_RUNS_PER_DAY} runs reached`);
    return false;
  }
  const rows = await getDb().insert(siteUpdates)
    .values({ id: set.id, scope: set.scope, gameIds, lastKickoff: new Date(set.lastKickoff), claimedAt: new Date(), attempts: 1 })
    .onConflictDoUpdate({
      target: siteUpdates.id,
      set: { gameIds, claimedAt: new Date(), attempts: sql`${siteUpdates.attempts} + 1` },
      setWhere: sql`${siteUpdates.publishedAt} is null and ${siteUpdates.attempts} < ${MAX_ATTEMPTS}
        and ${siteUpdates.claimedAt} < now() - make_interval(mins => ${RETRY_AFTER_MIN})`,
    })
    .returning({ id: siteUpdates.id });
  return rows.length > 0;
}

async function publish(set: { id: string; scope: string }, games: any[]): Promise<void> {
  const result = await writeUpdate(await buildFacts(set, games));
  const publishedAt = new Date();
  await getDb().update(siteUpdates).set({
    publishedAt,
    headline: result.headline,
    items: result.items,
    model: UPDATE_MODEL,
    ...result.usage,
  }).where(sql`${siteUpdates.id} = ${set.id}`);
  forget("updates");
  updatePublished(set.scope, publishedAt.getTime());
  console.log(`[updates] ${set.id}: ${games.length} games, ${result.items.length} lines, ${result.dropped.length} dropped, ` +
    `${result.usage.searches} searches, ${result.usage.inputTokens} in / ${result.usage.outputTokens} out`);
  for (const reason of result.dropped) console.log(`[updates]   dropped: ${reason}`);
}

/** Writes the newest missing update for one competition. Returns false if there was nothing to do. */
export async function runUpdate(scope: string, now = Date.now(), catchUp?: number): Promise<boolean> {
  const from = new Date(now - (catchUp ?? DAY) - 6 * DAY);
  const known = await fetchPlan(scope, new Date(now));
  const sets = catchUp ? planSets(scope, await fetchFixtures(scope, from, new Date(now))) : known;
  if (!dueSet(sets, new Set(), now, catchUp)) return false;

  const covered = new Set((await savedUpdates()).filter(r => r.publishedAt).flatMap(r => r.gameIds));
  const set = dueSet(sets, covered, now, catchUp);
  if (!set) return false;
  const games = gamesToCover(set, await fetchFixtures(scope, from, new Date(now)), covered, now);
  if (!games?.length || !(await claim(set, games.map(g => String(g.id))))) return false;

  await publish(set, games);
  return true;
}

/** Writes a competition's newest saved update again, for when the format changes. */
export async function rewriteLatest(scope: string): Promise<boolean> {
  const row = (await savedUpdates()).find(r => r.scope === scope && r.publishedAt);
  if (!row) return false;
  const last = row.lastKickoff.getTime();
  const events = await fetchFixtures(scope, new Date(last - 6 * DAY), row.lastKickoff);
  const games = events.filter(e => row.gameIds.includes(String(e.id)));
  if (games.length === 0) return false;
  await publish(row, games);
  return true;
}

let notesDay = "";

/** Once a day, has the agent check the notes under the tables. Shares the daily run limit and the updates table. */
async function checkNotes(now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  if (notesDay === day || now.getUTCHours() < 8) return;
  notesDay = day; // one try a day: a missed day costs nothing, since each note has its own end date
  const leagues = await Promise.all(leagueSlugs.map(fetchLeagueData));
  if (leagues.some(l => l.standings.length === 0)) throw new Error("a table is missing");
  const set = { id: `notes:${day}`, scope: "notes", lastKickoff: Date.parse(day) };
  if (!(await claim(set, []))) return;

  const teams = Object.fromEntries(leagues.map(l => [l.slug, l.standings.map(t => t.teamName)]));
  const tables = Object.fromEntries(leagues.map(l => [l.slug, l.standings.map(t => tableLine(t, l))]));
  const { notes, dropped, usage } = await reviewNotes(tables, teams, now);
  await getDb().update(siteUpdates).set({
    publishedAt: new Date(),
    items: notes as unknown as UpdateItem[],
    model: UPDATE_MODEL,
    ...usage,
  }).where(sql`${siteUpdates.id} = ${set.id}`);
  forgetNotes();
  console.log(`[notes] checked: ${notes.filter(n => !n.removed).length} notes, ${dropped.length} changes dropped, ` +
    `${usage.searches} searches, ${usage.inputTokens} in / ${usage.outputTokens} out`);
  for (const reason of dropped) console.log(`[notes]   dropped: ${reason}`);
}

/** Only the live server writes on its own; local runs use `npm run updates:run`. */
export function schedulerEnabled(): boolean {
  return process.env.NODE_ENV === "production" && historyEnabled() && !!process.env.OPENAI_API_KEY;
}

export function startUpdateScheduler(): void {
  if (!schedulerEnabled()) {
    console.log("[updates] scheduler off (needs production, DATABASE_URL and OPENAI_API_KEY)");
    return;
  }
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    for (const scope of updateScopes) {
      try {
        await runUpdate(scope);
      } catch (error) {
        console.error(`[updates] ${scope} failed:`, error instanceof Error ? error.message : error);
      }
    }
    try {
      await checkNotes(); // after the match updates, which come first if the daily limit is near
    } catch (error) {
      console.error("[notes] check failed:", error instanceof Error ? error.message : error);
    }
    busy = false;
  };
  setInterval(tick, 5 * 60 * 1000).unref();
  setTimeout(tick, 60_000).unref();
  console.log("[updates] scheduler on");
}
