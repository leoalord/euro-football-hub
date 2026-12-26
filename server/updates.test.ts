import test from "node:test";
import assert from "node:assert/strict";
import { dueSet, gamesToCover, planSets } from "./update-plan.ts";
import { checkDraft, lineProblem, pagesRead, type UpdateFacts } from "./update-writer.ts";

const game = (id: string, date: string, state = "pre", timeValid = true) => ({
  id, date, status: { type: { state, completed: state === "post", name: state === "pre" ? "STATUS_SCHEDULED" : "X" } },
  competitions: [{ timeValid }],
});
const due = (scope: string, games: any[]) => planSets(scope, games).map(s => [new Date(s.dueAt).toISOString().slice(0, 16), s.gameIds.length]);

test("a Premier League Saturday gives two updates, each after its games", () => {
  const day = ["12:30", "15:00", "15:00", "15:00", "17:30"].map((t, i) => game(String(i), `2027-01-16T${t}Z`));
  assert.deepEqual(due("eng.1", day), [["2027-01-16T17:15", 4], ["2027-01-16T19:45", 1]]);
});

test("no update on days without games, midweek for leagues, or for unconfirmed kickoffs", () => {
  assert.deepEqual(due("eng.1", []), []);
  assert.deepEqual(due("eng.1", [game("1", "2026-12-30T19:30Z")]), []);
  assert.deepEqual(due("ita.1", [game("1", "2027-02-28T20:00Z", "pre", false)]), []);
  assert.deepEqual(due("eng.1", [game("1", "2027-01-18T20:00Z")]), [["2027-01-18T22:15", 1]]);
});

test("European nights split into early and late games", () => {
  const night = ["17:45", "17:45", "20:00", "20:00", "20:00"].map((t, i) => game(String(i), `2027-01-19T${t}Z`));
  assert.deepEqual(due("uefa.champions", night), [["2027-01-19T20:00", 2], ["2027-01-19T22:15", 3]]);
});

test("waits for unfinished games, then covers midweek games too, once", () => {
  const plan = planSets("eng.1", [game("sat", "2027-01-02T20:00Z")]);
  const now = plan[0].dueAt;
  const midweek = game("wed", "2026-12-30T19:30Z", "post");
  const old = game("old", "2026-12-20T14:00Z", "post");
  assert.equal(dueSet(plan, new Set(), now - 1), undefined);
  const set = dueSet(plan, new Set(), now)!;
  assert.equal(gamesToCover(set, [old, midweek, game("sat", "2027-01-02T20:00Z", "in")], new Set(), now), undefined);
  const done = [old, midweek, game("sat", "2027-01-02T20:00Z", "post")];
  assert.deepEqual(gamesToCover(set, done, new Set(), now)!.map(g => g.id), ["wed", "sat"]);
  assert.deepEqual(gamesToCover(set, done, new Set(["wed"]), now)!.map(g => g.id), ["sat"]);
  assert.equal(dueSet(plan, new Set(["sat"]), now), undefined);
});

const facts: UpdateFacts = {
  competition: "Premier League", table: [], chances: ["Arsenal title chance now 79%, was 74% on 2026-12-26"],
  games: [{ date: "", home: "Arsenal", away: "Manchester United", score: "3-2", goals: [], redCards: [] }],
};

test("wrong scores, unknown percentages and links are rejected", () => {
  assert.equal(lineProblem("Arsenal won 3-2 and are 79% to win the title, up from 74%.", facts), undefined);
  assert.equal(lineProblem("United lost 2–3.", facts), undefined);
  assert.match(lineProblem("Arsenal won 3-1.", facts)!, /score/);
  assert.match(lineProblem("Arsenal are 85% to win it.", facts)!, /85%/);
  assert.match(lineProblem("See https://example.com", facts)!, /link/);
});

test("a source must be a trusted page the search really returned", () => {
  const pages = pagesRead({ output: [{ type: "web_search_call", action: { type: "search", sources: [
    { url: "https://www.bbc.com/sport/football/articles/abc?utm_source=openai" }, { url: "https://spam.example/x" },
  ] } }] });
  const { items, dropped } = checkDraft({ headline: "Arsenal beat United", items: [
    { kind: "news", lead: "Lead", text: "Real source.", source_url: "https://www.bbc.com/sport/football/articles/abc" },
    { kind: "news", lead: "Lead", text: "Invented source.", source_url: "https://www.bbc.com/sport/football/articles/zzz" },
    { kind: "news", lead: "Lead", text: "Untrusted source.", source_url: "https://spam.example/x" },
    { kind: "news", lead: "Lead", text: "Arsenal won 3-2.", source_url: null },
  ] }, facts, pages);
  assert.deepEqual(items.map(i => i.text), ["Real source.", "Arsenal won 3-2."]);
  assert.equal(items[0].sourceUrl, "https://www.bbc.com/sport/football/articles/abc");
  assert.equal(dropped.length, 2);
});
