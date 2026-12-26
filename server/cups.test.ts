import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cupStatuses, displayStatus, eventRound, progressedTeamId } from "./cup-events.ts";
import { buildRounds, currentStage } from "./european-cups.ts";
import { parseEvent } from "./domestic-cups.ts";

// Captured from ESPN: 2025-26 Champions League knockouts and December 2026 cup rounds
const { ucl, dfb, coppa, leagueCupSemis } = JSON.parse(fs.readFileSync("server/fixtures/cup-events.json", "utf-8"));
const clone = <T>(x: T): T => structuredClone(x);
const teamId = (events: any[], name: string) =>
  events.flatMap(e => e.competitions[0].competitors).find((c: any) => c.team.displayName === name).team.id;

test("the final is complete, names its winner and stays on screen", () => {
  const rounds = buildRounds(clone(ucl));
  const final = rounds.find(r => r.name === "Final")!.ties[0];
  assert.equal(final.isComplete, true);
  assert.equal(final.winner, teamId(ucl, "Paris Saint-Germain"));
  assert.match(final.aggregateNote!, /on penalties/);
  const leaguePhase = { label: "League Phase", tables: [], recentMatches: [], upcomingMatches: [] };
  const only = rounds.filter(r => r.name === "Final");
  assert.deepEqual(currentStage(only, leaguePhase, true), { phase: "knockout", currentRound: "Final" });
});

test("every finished two-legged tie sends one team through", () => {
  for (const tie of buildRounds(clone(ucl)).flatMap(r => r.ties).filter(t => t.matches.length === 2)) {
    assert.ok(tie.winner, `${tie.team1.name} v ${tie.team2.name}`);
  }
});

test("a live second leg decides nothing", () => {
  const events = clone(ucl);
  const second = events.find((e: any) => e.competitions[0].leg?.value === 2);
  second.status.type = { name: "STATUS_SECOND_HALF", state: "in", completed: false };
  second.competitions[0].competitors.forEach((c: any) => { delete c.advance; delete c.aggregateScore; });
  const ids = second.competitions[0].competitors.map((c: any) => c.team.id);
  const round = buildRounds(events).find(r => r.name === eventRound(second))!;
  const tie = round.ties.find(t => ids.includes(t.team1.id) && ids.includes(t.team2.id))!;
  assert.equal(tie.isComplete, false);
  assert.equal(tie.winner, undefined);
  assert.equal(displayStatus(second), "STATUS_IN_PROGRESS");
});

test("winning a first leg is not going through", () => {
  const first = ucl.find((e: any) => e.competitions[0].leg?.value === 1);
  assert.equal(progressedTeamId(first), undefined);
});

test("cup winners stay in between rounds; losers and champions leave", () => {
  const status = cupStatuses(clone(dfb));
  assert.equal(status.get(teamId(dfb, "Bayern Munich"))!.alive, true);
  assert.equal(status.get(teamId(dfb, "Hertha Berlin"))!.alive, false);
  assert.equal(cupStatuses(clone(coppa)).get(teamId(coppa, "Fiorentina"))!.alive, true, "won on penalties");
  assert.equal(cupStatuses(clone(coppa)).get(teamId(coppa, "Napoli"))!.alive, false, "lost on penalties");
  assert.equal(cupStatuses(clone(leagueCupSemis)).get(teamId(leagueCupSemis, "Arsenal"))!.alive, true);
  const finished = cupStatuses(clone(ucl));
  assert.equal(finished.get(teamId(ucl, "Paris Saint-Germain"))!.alive, false, "the competition is over");
});

test("league-phase teams are judged by position once their matches end", () => {
  const event = clone(dfb[0]);
  event.season.slug = "league-phase";
  const [a, b] = event.competitions[0].competitors.map((c: any) => c.team.id);
  const status = cupStatuses([event], new Map([[a, 24], [b, 25]]));
  assert.equal(status.get(a)!.alive, true);
  assert.equal(status.get(b)!.alive, false);
  assert.equal(cupStatuses([event]).size, 0, "no table, no claim");
});

test("penalty scores come from the shootout", () => {
  const match = parseEvent(coppa.find((e: any) => e.status.type.name === "STATUS_FINAL_PEN"))!;
  assert.deepEqual([match.homeTeam.penaltyScore, match.awayTeam.penaltyScore], [2, 1]);
});
