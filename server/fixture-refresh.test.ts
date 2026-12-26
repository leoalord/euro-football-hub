import assert from "node:assert/strict";
import test from "node:test";
import { scheduleFixtureChecks } from "../shared/fixture-refresh.ts";
import { awaitingUpdate, cupFixtures, domesticFixtures, leagueFixtures, PENDING } from "../shared/fixture-status.ts";
import type { DomesticCupData, EuropeanCupData, LeagueData, Match } from "../shared/schema.ts";
import { cached, invalidate, peekCache } from "./cache.ts";
import { planFixtureRefresh } from "./fixture-refresh.ts";
import { parseScoreboardEvents } from "./espn.ts";

const minute = 60_000;
const start = Date.parse("2026-12-26T20:00:00Z");
const fixture = (status = "Scheduled", offset = 0) => ({
  status, date: new Date(start + offset * minute).toISOString(),
});

test("one check at two hours for concurrent kickoffs, even with early full time", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  let calls = 0;
  const cancel = scheduleFixtureChecks([
    fixture("Second Half"), fixture("STATUS_SCHEDULED"), fixture("Full Time"),
    fixture("STATUS_FULL_TIME", 2),
  ], () => calls++);
  t.mock.timers.tick(120 * minute - 1);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
  t.mock.timers.tick(2 * minute);
  assert.equal(calls, 2);
  t.mock.timers.tick(3 * minute);
  assert.equal(calls, 3);
  cancel();
  t.mock.timers.tick(5 * minute);
  assert.equal(calls, 3);
});

test("replacing a schedule cancels moved games and stops extra-time retries once final", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  let calls = 0;
  const plan = (fixtures: ReturnType<typeof fixture>[]) =>
    planFixtureRefresh("cup", fixtures, [], async () => ++calls);
  plan([fixture()]);
  plan([fixture("STATUS_IN_PROGRESS", 30)]);
  t.mock.timers.tick(120 * minute);
  assert.equal(calls, 0);
  t.mock.timers.tick(30 * minute);
  assert.equal(calls, 1);
  plan([fixture("STATUS_IN_PROGRESS", 30)]);
  t.mock.timers.tick(5 * minute);
  assert.equal(calls, 2);
  plan([fixture("STATUS_FINAL_AET", 30)]);
  t.mock.timers.tick(5 * minute);
  assert.equal(calls, 2);
});

test("ignore unknown times, called-off matches and games past the retry window", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  let calls = 0;
  scheduleFixtureChecks([
    { ...fixture(), timeTbc: true }, { status: "Scheduled", date: "TBD" },
    fixture("Postponed"), fixture("STATUS_CANCELED"), fixture("First Half", -241),
  ], () => calls++);
  t.mock.timers.tick(240 * minute);
  assert.equal(calls, 0);
});

test("a long cup schedule doesn't overflow setTimeout or fetch early", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  let calls = 0;
  const offset = 30 * 24 * 60;
  const cancel = scheduleFixtureChecks([fixture("Scheduled", offset)], () => calls++);
  t.mock.timers.tick(2_147_483_647);
  assert.equal(calls, 0);
  t.mock.timers.tick((offset + 120) * minute - 2_147_483_647);
  assert.equal(calls, 1);
  cancel();
});

test("two-hour check bypasses fresh nested caches and preserves fallback age on failure", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start + 119 * minute });
  const read = () => cached("league:test", 5 * minute, () => cached("matches:test", 5 * minute, async () => Date.now()));
  const initial = await read();
  let updated: Promise<number> | undefined;
  planFixtureRefresh("test", [fixture()], ["league:test", "matches:test"], () => updated = read());
  t.mock.timers.tick(minute);
  assert.equal(await updated, initial + minute);
  const timestamp = peekCache("matches:test")!.timestamp;
  t.mock.timers.tick(minute);
  invalidate(["matches:test"]);
  const fallback = await cached("matches:test", 5 * minute, async () => { throw Error("offline"); });
  assert.equal(fallback, initial + minute);
  assert.equal(peekCache("matches:test")!.timestamp, timestamp);
  planFixtureRefresh("test", [], [], read);
});

test("a request from before the deadline cannot overwrite a newer final score", async () => {
  let finish!: (value: string) => void;
  const first = cached("race", minute, () => new Promise<string>(resolve => { finish = resolve; }));
  await Promise.resolve();
  invalidate(["race"]);
  await cached("race", minute, async () => "Final");
  finish("Second Half");
  await first;
  assert.equal(peekCache("race")?.data, "Final");
});

test("only fresh reports show live scores and a confirmed final supersedes a stale fixture", () => {
  const now = start + 120 * minute;
  const fresh = new Date(now).toISOString();
  const live = { ...fixture("Second Half"), id: "a", homeTeam: { score: 1 }, awayTeam: { score: 0 } } as Match;
  const league = { nextMatches: [live], upcomingMatches: [], latestResults: [], recentMatches: [] } as LeagueData;
  assert.equal(leagueFixtures({ ...league, fixturesReadAt: fresh }, now).nextMatches[0].status, "Second Half");
  const pending = leagueFixtures(league, now).nextMatches[0];
  assert.equal(pending.status, PENDING);
  assert.equal(pending.homeTeam.score, null);
  assert.equal(live.homeTeam.score, 1);
  assert.equal(awaitingUpdate(live, new Date(now - minute).toISOString(), now), true);
  assert.equal(awaitingUpdate(live, fresh, now + 15 * minute), true);
  assert.equal(awaitingUpdate(fixture(), fresh, now), true);
  assert.equal(awaitingUpdate(fixture("Postponed"), fresh, now), false);
  const [final] = parseScoreboardEvents([{
    id: "a", date: live.date, status: { type: { completed: true } },
    competitions: [{ status: { type: { description: "Second Half" } }, competitors: [{ score: "1" }, { score: "2" }] }],
  }], new Map());
  assert.equal(final.status, "Full Time");
  assert.equal(final.awayTeam.score, 2);
  assert.equal(leagueFixtures({ ...league, recentMatches: [final] }, now).nextMatches.length, 0);
});

test("stale cup scores disappear from domestic games, league phase and incomplete ties", () => {
  const match = { ...fixture("STATUS_IN_PROGRESS"), homeTeam: { score: 2 }, awayTeam: { score: 0 } };
  const lastUpdated = new Date(start).toISOString();
  const now = start + 125 * minute;
  const domestic = domesticFixtures({ lastUpdated, upcomingMatches: [match] } as DomesticCupData, now);
  assert.equal(domestic.upcomingMatches[0].status, PENDING);
  const cup = cupFixtures({
    lastUpdated, leaguePhase: { upcomingMatches: [match] },
    rounds: [{ ties: [{ matches: [match], isComplete: false, aggregateScore: "3-0" }] }],
  } as EuropeanCupData, now);
  assert.equal(cup.leaguePhase?.upcomingMatches[0].status, PENDING);
  assert.equal(cup.rounds[0].ties[0].aggregateScore, undefined);
  assert.equal(cup.rounds[0].ties[0].matches[0].homeTeam.score, null);
});

test("Fixtures and Overview order ranked matches by day and kickoff, keeping match context", () => {
  const scheduled = (id: string, date: string) => ({ id, date, status: "Scheduled" } as Match);
  const first = scheduled("first", "2026-12-27T14:00Z");
  const second = scheduled("second", "2026-12-27T16:30Z");
  const later = { ...scheduled("later", "2026-12-30T19:30Z"), importance: 95 };
  const last = { ...scheduled("last", "2026-12-30T20:15Z"), importance: 99 };
  const ranked = [last, later, second, first];
  const league = {
    nextMatches: ranked, upcomingMatches: [...ranked], recentMatches: [], latestResults: [],
  } as LeagueData;
  const view = leagueFixtures(league, start);
  assert.deepEqual(view.nextMatches, [first, second, later, last]);
  assert.deepEqual(view.upcomingMatches, view.nextMatches);
  assert.equal(ranked[0], last, "don't reorder the cached response in place");
});
