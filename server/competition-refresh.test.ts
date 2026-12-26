import test from "node:test";
import assert from "node:assert/strict";
import { cached, peekCache } from "./cache.ts";
import { competitionChanges, needsFixtureCheck, observeFixtures, updatePublished } from "./competition-refresh.ts";
import { cupSchedule, cupHeadlines, cupStory } from "./cup-feed.ts";
import { refreshCompetition } from "../client/src/hooks/use-auto-refresh.ts";
import { QueryClient } from "@tanstack/react-query";
import type { DomesticCupData, LeagueData } from "@shared/schema";

const hour = 3_600_000;
const start = Date.parse("2026-12-26T15:00Z");
const fixture = (id: string, offset = 0) => ({
  id, status: "Scheduled", date: new Date(start + offset).toISOString(), scores: [null, null],
});

test("a score change invalidates news for its own competition only", async () => {
  const cup = "eng.fa", league = "eng.1";
  for (const slug of [cup, league]) {
    await cached("news:" + slug, hour, async () => ["story"]);
    observeFixtures(slug, [fixture("a"), fixture("b")], start - hour);
    observeFixtures(slug, [fixture("b"), fixture("a")], start);
    assert.equal(competitionChanges()[slug], undefined);
  }
  const live = { ...fixture("a"), status: "STATUS_IN_PROGRESS", scores: [0, 0] };
  observeFixtures(cup, [live, fixture("b")], start + 1);
  assert.equal(peekCache("news:" + cup)?.invalidated, true);
  assert.ok(!peekCache("news:" + league)?.invalidated);
  await cached("news:" + cup, hour, async () => ["updated"]);
  observeFixtures(cup, [live, fixture("b")], start + 2);
  assert.ok(!peekCache("news:" + cup)?.invalidated);
  assert.deepEqual(competitionChanges()[cup], { fixtures: start + 2, news: start + 1 });
  observeFixtures(cup, [{ ...live, scores: [1, 0] }, fixture("b")], start + 3);
  assert.equal(competitionChanges()[cup].news, start + 3);
  assert.equal(competitionChanges()[league], undefined);
});

test("inactive competitions skip match polling until kickoff or calendar discovery", () => {
  const slug = "ita.1";
  observeFixtures(slug, [fixture("one", hour)], start);
  assert.equal(needsFixtureCheck(slug, start), false);
  assert.equal(needsFixtureCheck(slug, start + hour), true);
  observeFixtures(slug, [{ ...fixture("one", hour), status: "Full Time" }], start + 3 * hour);
  assert.equal(needsFixtureCheck(slug, start + 3 * hour), false);
  assert.equal(needsFixtureCheck(slug, start + 9 * hour), true);
  observeFixtures(slug, [fixture("one", 12 * hour)], start + 10 * hour);
  assert.equal(competitionChanges()[slug].news, start + 10 * hour);
});

test("published updates target their own league and leave a different league alone", async () => {
  for (const slug of ["ger.1", "fra.1"]) {
    await cached("league:" + slug, hour, async () => slug);
  }
  updatePublished("ger.1", start);
  assert.deepEqual(competitionChanges()["ger.1"], { news: start, update: start });
  assert.equal(competitionChanges()["fra.1"], undefined);
  assert.ok(peekCache("league:ger.1")?.invalidated);
  assert.ok(!peekCache("league:fra.1")?.invalidated);
});

test("the browser replaces one card and marks only its full schedule stale", async () => {
  const requests: string[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { queryFn: async ({ queryKey }) => {
    requests.push(queryKey.join("/"));
    return { slug: queryKey[1], news: [], currentRound: "Final" };
  } } } });
  const cups = ["eng.fa", "eng.league_cup"].map(slug => ({ slug, recentResults: [] } as DomesticCupData));
  client.setQueryData(["/api/domestic-cups"], cups);
  for (const c of cups) client.setQueryData(["/api/cups", c.slug, "matches"], {});
  await refreshCompetition(client, cups[0]);
  const updated = client.getQueryData<DomesticCupData[]>(["/api/domestic-cups"])!;
  assert.equal(updated[0].currentRound, "Final");
  assert.equal(updated[1], cups[1]);
  assert.equal(client.getQueryState(["/api/cups", "eng.fa", "matches"])?.isInvalidated, true);
  assert.equal(client.getQueryState(["/api/cups", "eng.league_cup", "matches"])?.isInvalidated, false);
  const leagues = ["eng.1", "ger.1"].map(slug => ({ slug, standings: [], news: [] } as LeagueData));
  client.setQueryData(["/api/dashboard"], { leagues });
  await refreshCompetition(client, leagues[1]);
  assert.deepEqual(requests, ["/api/cups/eng.fa/overview", "/api/league/ger.1"]);
  client.clear();
});

test("cup feeds retain the full season, live matches, and penalty scores", () => {
  const events = Array.from({length: 22}, (_, i) => ({
    id: String(i), date: new Date(start + i * hour).toISOString(),
    status: { type: i < 11 ? { completed: true, name: "STATUS_FINAL_PEN" } :
      i === 11 ? { state: "in", name: "STATUS_FIRST_HALF" } : { state: "pre", name: "STATUS_SCHEDULED" } },
    competitions: [{ competitors: ["home","away"].map((side, index) => ({
      homeAway: side, team: { id: side, displayName: side }, score: "1", shootoutScore: i < 11 ? 5 - index : null,
    })) }],
  }));
  const { results, fixtures } = cupSchedule(events, "now");
  assert.equal(results.length, 11);
  assert.equal(results[0].id, "10");
  assert.equal(results[0].awayTeam.penaltyScore, 4);
  assert.equal(fixtures.length, 11);
  assert.equal(fixtures[0].status, "STATUS_IN_PROGRESS");
  assert.equal(fixtures.at(-1)?.id, "21");
});

test("cup headlines reject unrelated cross-tags, stale articles and duplicate URLs", () => {
  const categories = ["English FA Cup","English Premier League"].map(description => ({type:"league",description}));
  assert.equal(cupStory("eng.fa", { categories, headline: "Transfer update" }), false);
  assert.equal(cupStory("eng.fa", { categories, headline: "FA Cup draw" }), true);
  const item = { id:"a", headline:"FA Cup draw", published:new Date(start).toISOString(), url:"https://example.org/a", description:"", type:"Story", source:"ESPN" };
  assert.deepEqual(cupHeadlines([item, { ...item, id:"b" }, { ...item, id:"c", url:"https://example.org/c", published:"2025-06-10" }], start), [item]);
});

test("a league schedule sliding forward does not count as new match news", () => {
  const day = 24 * hour;
  observeFixtures("esp.1", [fixture("old", -59.5 * day), fixture("next", day)], start);
  observeFixtures("esp.1", [fixture("next", day), fixture("distant", 24.5 * day)], start + day);
  assert.equal(competitionChanges()["esp.1"], undefined);
  observeFixtures("esp.1", [fixture("next", 2 * day), fixture("distant", 24.5 * day)], start + day + 1);
  assert.equal(competitionChanges()["esp.1"].news, start + day + 1);
});
