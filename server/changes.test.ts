import test from "node:test";
import assert from "node:assert/strict";
import type { StandingEntry } from "@shared/schema";
import { baselineDay, chanceMove, tableChanges, type SavedRow } from "./changes.ts";

// Every row here is made up
const now = new Date("2027-01-10T09:00:00Z");
const team = (teamId: string, rank: number, extra: Partial<StandingEntry> = {}) =>
  ({ teamId, teamName: `Team ${teamId}`, rank, points: 30 - rank, gamesPlayed: 18, ...extra }) as StandingEntry;
const saved = (day: string, teamId: string, rank: number, extra: Partial<SavedRow> = {}): SavedRow =>
  ({ day, teamId, rank, points: 0, gamesPlayed: 17, titlePct: null, titleLabel: null, relegationPct: null, relegationLabel: null, ...extra });
const pct = (n: number, extra = {}) => ({ pct: n, label: `${Math.round(n)}%`, ...extra });

test("no saved rows: nothing to show", () => {
  assert.equal(tableChanges([team("a", 1)], [], now), undefined);
});

test("week-old history is compared with the day closest to a week ago", () => {
  const rows = ["2027-01-01", "2027-01-03", "2027-01-09"].flatMap(d => [saved(d, "a", d === "2027-01-03" ? 4 : 9), saved(d, "b", 2)]);
  const changes = tableChanges([team("a", 1), team("b", 2)], rows, now)!;
  assert.equal(changes.since, "2027-01-03");
  assert.equal(changes.daysAgo, 7);
  assert.deepEqual(Object.keys(changes.teams), ["a"]);
  assert.equal(changes.teams.a.wasRank, 4);
});

test("short history uses the oldest day and names it", () => {
  const rows = [saved("2027-01-07", "a", 3), saved("2027-01-09", "a", 2)];
  const changes = tableChanges([team("a", 1)], rows, now)!;
  assert.equal(changes.since, "2027-01-07");
  assert.equal(changes.daysAgo, 3);
});

test("a gap in history falls to the nearest day; today and very old days don't count", () => {
  assert.equal(baselineDay([saved("2026-12-31", "a", 1), saved("2027-01-08", "a", 1)], now), "2026-12-31");
  assert.equal(baselineDay([saved("2027-01-10", "a", 1)], now), undefined);
  assert.equal(baselineDay([saved("2026-11-01", "a", 1)], now), undefined);
});

test("a team missing from the saved day gets no change, and the others still do", () => {
  const changes = tableChanges([team("a", 1), team("new", 2)], [saved("2027-01-03", "a", 2)], now)!;
  assert.deepEqual(Object.keys(changes.teams), ["a"]);
});

test("last season's rows are ignored", () => {
  const rows = [saved("2027-01-03", "a", 5, { gamesPlayed: 38 })];
  assert.equal(tableChanges([team("a", 1)], rows, now), undefined);
});

test("a missing chance on either side is not zero", () => {
  assert.equal(chanceMove(pct(40), null, null), undefined);
  assert.equal(chanceMove(undefined, 40, "40%"), undefined);
  const changes = tableChanges([team("a", 1, { titleChance: pct(40) })], [saved("2027-01-03", "a", 1)], now)!;
  assert.deepEqual(changes.teams, {});
});

test("small moves are left out, and rough prices need a bigger one", () => {
  assert.equal(chanceMove(pct(42), 40, "40%"), undefined);
  assert.deepEqual(chanceMove(pct(48), 40, "40%"), { was: "40%", up: true, points: 8 });
  assert.deepEqual(chanceMove(pct(30), 40, "40%"), { was: "40%", up: false, points: 10 });
  assert.equal(chanceMove(pct(48, { thin: true }), 40, "40%"), undefined);
});

test("the number shown matches the two rounded figures", () => {
  // 48.4 to 53.6 is 5.2, but the page shows 48% and 54%
  assert.equal(chanceMove(pct(53.6), 48.4, "48%")!.points, 6);
});

test("a limit like <4% never gives an exact number", () => {
  const up = chanceMove(pct(12), 2, "<4%")!;
  assert.deepEqual(up, { was: "<4%", up: true, points: undefined });
  assert.equal(chanceMove(pct(6), 2, "<4%"), undefined); // could be as little as 2 points
  assert.equal(chanceMove({ pct: 2, label: "<4%", upperBound: true }, 0.5, "<1%"), undefined);
});
