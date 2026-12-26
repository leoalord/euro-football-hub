import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type { LeagueSlug, StandingEntry } from "@shared/schema";
import { attachChances, computeInsights, dropStrayZones, markConfirmed, parseScoreboardEvents, readTimeOf, withDeductions, zoneLabel } from "./espn.ts";
import { cached, forget } from "./cache.ts";
import { parseMarkets } from "./kalshi.ts";

// Captured from ESPN and Kalshi in December 2026
const captured = JSON.parse(fs.readFileSync("server/fixtures/leagues.json", "utf-8"));

function row(r: any, totalGames: number): StandingEntry {
  const gamesRemaining = totalGames - r.gamesPlayed;
  return {
    rank: r.rank, teamId: r.teamId, teamName: r.teamName, teamAbbreviation: "", teamLogo: "",
    gamesPlayed: r.gamesPlayed, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0,
    points: r.points, zone: zoneLabel(r.espnZone), gamesRemaining, maxPossiblePoints: r.points + gamesRemaining * 3,
  };
}
const table = (slug: string): StandingEntry[] =>
  captured[slug].table.map((r: any) => row(r, captured[slug].table.length === 20 ? 38 : 34));
const simple = (points: number[], gamesPlayed: number, total = 38) =>
  points.map((p, i) => row({ rank: i + 1, teamId: String(i + 1), teamName: `Team ${i + 1}`, gamesPlayed, points: p }, total));

test("all 96 teams are kept and each matches its own two markets", () => {
  let teams = 0;
  for (const slug of Object.keys(captured)) {
    const standings = table(slug);
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => warnings.push(m);
    try {
      attachChances(standings, {
        title: parseMarkets(captured[slug].title),
        relegation: parseMarkets(captured[slug].relegation),
      });
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(warnings, []);
    teams += standings.length;
  }
  assert.equal(teams, 96);
});

test("Paris Saint-Germain and Paris FC get different numbers", () => {
  const standings = table("fra.1");
  attachChances(standings, { title: parseMarkets(captured["fra.1"].title), relegation: [] });
  const psg = standings.find(t => t.teamName === "Paris Saint-Germain")!;
  assert.ok(psg.titleChance!.pct > 50);
  assert.ok((standings.find(t => t.teamName === "Paris FC")!.titleChance?.pct ?? 0) < 20);
});

test("no odds source means no numbers, never a stand-in", () => {
  const standings = table("eng.1");
  attachChances(standings, null);
  assert.ok(standings.every(t => !t.titleChance && !t.relegationChance));
});

test("nobody is called relegated or champions in December", () => {
  for (const slug of Object.keys(captured) as LeagueSlug[]) {
    const standings = table(slug);
    markConfirmed(standings, slug);
    assert.ok(standings.every(t => !t.confirmed && t.zone !== "Relegated"));
  }
  assert.equal(table("ita.1").filter(t => t.zone === "Relegation zone").length, 3);
  assert.equal(table("ger.1").find(t => t.rank === 16)!.zone, "Relegation play-off");
});

test("outcomes are confirmed only once no result can change them", () => {
  const points = [90, 80, ...Array(15).fill(50), 30, 20, 20];
  const open = simple(points, 34); // 12 points still available
  markConfirmed(open, "eng.1");
  assert.equal(open[0].confirmed, undefined);
  assert.deepEqual(open.filter(t => t.confirmed).map(t => t.rank), [18, 19, 20]);
  const later = simple(points, 35);
  markConfirmed(later, "eng.1");
  assert.equal(later[0].confirmed, "champions");
  // 18-team leagues: 16th plays off, so only two go straight down
  const german = simple([...Array(15).fill(50), 20, 19, 18], 34, 34);
  markConfirmed(german, "ger.1");
  assert.deepEqual(german.filter(t => t.confirmed === "relegated").map(t => t.rank), [17, 18]);
});

test("the race for Europe includes Germany's 7th place", () => {
  const german = table("ger.1");
  const { europe } = computeInsights(german, "ger.1");
  assert.ok(europe!.startsWith(german[7].teamName), europe);
});

test("a cup winner lower down doesn't move the European cut-off", () => {
  const spanish = table("esp.1"); // 10th holds a Europa League place
  const { europe } = computeInsights(spanish, "esp.1");
  assert.ok(europe!.startsWith(spanish[7].teamName), europe);
});

test("level on points is not described as a lead", () => {
  const { title } = computeInsights(simple([21, 21, ...Array(18).fill(10)], 9), "eng.1");
  assert.match(title!, /level on points/);
});

test("hand-written notes expire", () => {
  assert.equal(computeInsights(table("eng.1"), "eng.1", new Date("2026-12-25")).notes?.length, 1);
  assert.equal(computeInsights(table("eng.1"), "eng.1", new Date("2027-02-01")).notes, undefined);
});

test("the Marseille note goes away once the table includes the deduction", () => {
  const notes = (points: number) => computeInsights(simple([35, 24], 14).map((t, i) => (i ? { ...t, teamName: "Marseille", wins: 9, draws: 0, points } : t)), "fra.1", new Date("2026-12-25")).notes;
  assert.equal(notes(27)?.[0].column, "points");
  assert.equal(notes(26), undefined);
  const lead = (points: number) => computeInsights(simple([35, 24], 14).map((t, i) => (i ? { ...t, teamName: "Marseille", wins: 9, draws: 0, points } : t)), "fra.1", new Date("2026-12-25")).title;
  assert.match(lead(27)!, /by 9 points/);
  assert.match(lead(26)!, /by 9 points/);
});

test("a table replaced by a background refresh keeps no read time", async () => {
  const old = table("eng.1");
  await cached("standings:eng.1", 60_000, async () => old);
  assert.ok(readTimeOf(old, "eng.1"));
  forget("standings:eng.1");
  await cached("standings:eng.1", 60_000, async () => table("eng.1"));
  assert.equal(readTimeOf(old, "eng.1"), undefined);
  forget("standings:eng.1");
});

test("a European place below a gap is dropped, relegation places stay", () => {
  const rows = [
    ["Champions League", 20], ["Europa League", 20], [undefined, 20], ["Europa League", 20], ["Relegation zone", 20],
  ].map(([zone, gamesRemaining]) => ({ zone, gamesRemaining })) as any[];
  dropStrayZones(rows);
  assert.deepEqual(rows.map(r => r.zone), ["Champions League", "Europa League", undefined, undefined, "Relegation zone"]);
});

test("a tie made by the deduction goes to goal difference, and derived numbers follow", () => {
  // Made-up totals: Marseille 28 on ESPN's table, 27 once docked, level with a team that has the better goal difference
  const table = simple([38, 28, 27, 20], 15).map((t, i) => ({
    ...t, goalDifference: [20, 11, 12, 0][i], ...(i === 1 ? { teamName: "Marseille", wins: 9, draws: 1 } : {}),
  }));
  const shown = withDeductions(table, "fra.1", new Date("2027-01-04"));
  assert.deepEqual(shown.map(t => [t.points, t.rank]), [[38, 1], [27, 2], [27, 3], [20, 4]]);
  assert.equal(shown[2].teamName, "Marseille");
  assert.equal(shown[2].ppg, 1.8);
  assert.equal(shown[2].maxPossiblePoints, 27 + 3 * (table[1].gamesRemaining ?? 0));
});

test("a postponed match has no score, whatever ESPN sends", () => {
  // Shape of Bromley v Notts County, Nov 14 2026: ESPN marks it Postponed and still says 0-0
  const event = (description: string) => ({
    id: "1", date: "2026-11-14T15:00Z",
    competitions: [{
      status: { type: { description, state: "post", completed: description === "Full Time" } },
      competitors: ["home", "away"].map(homeAway => ({ homeAway, score: "0", team: { id: homeAway, displayName: homeAway } })),
    }],
  });
  const scores = (description: string) => parseScoreboardEvents([event(description)], new Map()).map(m => [m.homeTeam.score, m.awayTeam.score])[0];
  assert.deepEqual(scores("Postponed"), [null, null]);
  assert.deepEqual(scores("Full Time"), [0, 0]);
  assert.deepEqual(scores("Abandoned"), [0, 0]); // play had started
});
