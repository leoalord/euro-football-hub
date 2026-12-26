import type { UpdateItem } from "@shared/schema";
import { date, integer, jsonb, pgTable, primaryKey, real, text, timestamp } from "drizzle-orm/pg-core";

/** One row per team per day. Chances are null when no source had a usable number. */
export const dailySnapshots = pgTable("daily_snapshots", {
  day: date("day").notNull(),
  league: text("league").notNull(),
  teamId: text("team_id").notNull(),
  source: text("source").notNull(),
  teamName: text("team_name").notNull(),
  rank: integer("rank").notNull(),
  points: integer("points").notNull(),
  gamesPlayed: integer("games_played").notNull(),
  titlePct: real("title_pct"),
  titleLabel: text("title_label"),
  relegationPct: real("relegation_pct"),
  relegationLabel: text("relegation_label"),
  oddsReadAt: timestamp("odds_read_at", { withTimezone: true }),
}, t => [primaryKey({ columns: [t.league, t.day, t.teamId, t.source] })]);

/** One row per set of games. publishedAt is empty while an update is being written or if it failed. */
export const siteUpdates = pgTable("site_updates", {
  id: text("id").primaryKey(),
  scope: text("scope").notNull(),
  gameIds: jsonb("game_ids").$type<string[]>().notNull(),
  lastKickoff: timestamp("last_kickoff", { withTimezone: true }).notNull(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  headline: text("headline"),
  items: jsonb("items").$type<UpdateItem[]>(),
  model: text("model"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  searches: integer("searches"),
});
