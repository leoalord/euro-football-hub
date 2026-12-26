import { and, asc, eq, gte } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { LeagueData, LeagueSlug } from "@shared/schema";
import { cached } from "./cache";
import { MAX_DAYS, type SavedRow } from "./changes";
import { dailySnapshots } from "./db-schema";

const SOURCE = "kalshi";
let db: NodePgDatabase | undefined;

export const historyEnabled = () => !!process.env.DATABASE_URL;

export function getDb(): NodePgDatabase {
  if (!db) {
    // Idle connections close quickly so the database can go to sleep
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
    });
    pool.on("error", err => console.error("[history] idle connection error:", err.message));
    db = drizzle(pool);
  }
  return db;
}

type Snapshot = typeof dailySnapshots.$inferInsert;

export function snapshotRows(league: LeagueData, day: string): Snapshot[] {
  return league.standings.map(t => ({
    day,
    league: league.slug,
    teamId: t.teamId,
    source: SOURCE,
    teamName: t.teamName,
    rank: t.rank,
    points: t.points,
    gamesPlayed: t.gamesPlayed,
    titlePct: t.titleChance?.pct ?? null,
    titleLabel: t.titleChance?.label ?? null,
    relegationPct: t.relegationChance?.pct ?? null,
    relegationLabel: t.relegationChance?.label ?? null,
    oddsReadAt: league.oddsReadAt ? new Date(league.oddsReadAt) : null,
  }));
}

const savedDay = new Map<string, string>();

/**
 * Saves the first complete reading of each day. Later refreshes the same day
 * never touch the database, so it isn't kept awake by the 5-minute refresh.
 */
export async function recordSnapshots(leagues: LeagueData[], now = new Date()): Promise<void> {
  if (!historyEnabled()) return;
  const day = now.toISOString().slice(0, 10);
  const due = leagues.filter(l => l.standings.length > 0 && l.oddsReadAt && savedDay.get(l.slug) !== day);
  if (due.length === 0) return;
  try {
    const saved = await getDb()
      .insert(dailySnapshots)
      .values(due.flatMap(l => snapshotRows(l, day)))
      .onConflictDoNothing()
      .returning({ teamId: dailySnapshots.teamId });
    for (const l of due) savedDay.set(l.slug, day);
    console.log(`[history] ${day}: ${saved.length} new rows`);
  } catch (error) {
    // The site works without history; the next refresh tries again
    console.error("[history] save failed:", error instanceof Error ? error.message : error);
  }
}

export async function fetchHistory(slug: LeagueSlug, days = 60) {
  const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return getDb()
    .select()
    .from(dailySnapshots)
    .where(and(eq(dailySnapshots.league, slug), gte(dailySnapshots.day, from)))
    .orderBy(asc(dailySnapshots.day), asc(dailySnapshots.rank));
}

/**
 * Saved days before today, for comparing the table. They can't change, so each league is read
 * once a day and the database can sleep. Without history the page simply shows no changes.
 */
export async function recentHistory(slug: LeagueSlug, now = new Date()): Promise<SavedRow[]> {
  if (!historyEnabled()) return [];
  const today = now.toISOString().slice(0, 10);
  try {
    return await cached(`history:${slug}:${today}`, 24 * 60 * 60 * 1000, async () =>
      (await fetchHistory(slug, MAX_DAYS)).filter(r => r.day < today));
  } catch (error) {
    console.error(`[history] ${slug} read failed:`, error instanceof Error ? error.message : error);
    return [];
  }
}
