import test from "node:test";
import assert from "node:assert/strict";
import type { Article, LeagueData, Match, StandingEntry } from "@shared/schema";
import { isDuplicate, rankNews, withoutRepeats } from "./news.ts";

// Made-up teams and stories
const now = Date.parse("2027-03-08T12:00:00Z");
const standings = Array.from({ length: 20 }, (_, i) => ({
  teamId: `t${i + 1}`, teamName: `Team ${i + 1}`, rank: i + 1, points: 60 - i * 3, gamesRemaining: 10,
  zone: i < 5 ? "Champions League" : i > 16 ? "Relegation zone" : undefined,
})) as StandingEntry[];
const match = (id: string, home: string, away: string, importance: number) =>
  ({ id, date: "2027-03-06T15:00Z", homeTeam: { id: home }, awayTeam: { id: away }, importance }) as Match;
const results = [match("big", "t1", "t2", 50), match("small", "t10", "t11", 5)];
let n = 0;
const story = (headline: string, extra: Partial<Article> = {}): Article => ({
  id: `a${++n}`, url: `https://example.com/${n}`, headline, description: "", published: "2027-03-07T09:00:00Z", source: "ESPN", type: "HeadlineNews", ...extra,
});
const rank = (articles: Article[]) => rankNews(articles, results, [], standings, "eng.1", now).map(a => a.headline);

test("stories on big results first, then race teams, general stories and rumors last", () => {
  const everyone = standings.map(t => t.teamId);
  assert.deepEqual(rank([
    story("Transfer rumors, news: Team 1 eye a striker", { teamIds: ["t1"], published: "2027-03-08T11:00:00Z" }),
    story("Best of the season so far", { teamIds: everyone }),
    story("Injury blow for mid-table side", { teamIds: ["t11"] }),
    story("Report on the small game", { eventId: "small", teamIds: ["t10", "t11"] }),
    story("Title leaders speak out", { teamIds: ["t1"] }),
    story("Report on the big game", { eventId: "big", teamIds: ["t1", "t2"] }),
  ]), ["Report on the big game", "Report on the small game", "Title leaders speak out", "Injury blow for mid-table side", "Best of the season so far", "Transfer rumors, news: Team 1 eye a striker"]);
});

test("a second story on the same match waits behind the other matches", () => {
  assert.deepEqual(rank([
    story("Manager reacts", { eventId: "big", type: "Media" }),
    story("Report on the big game", { eventId: "big", published: "2027-03-07T10:00:00Z" }),
    story("Report on the small game", { eventId: "small" }),
  ]), ["Report on the big game", "Report on the small game", "Manager reacts"]);
});

test("duplicates go, but previews that differ only in the teams stay", () => {
  const a = story("Captain ruled out for six weeks with knee injury", { teamIds: ["t1"] });
  const b = story("Knee injury: captain ruled out for six weeks", { teamIds: ["t1"], published: "2027-03-07T11:00:00Z" });
  assert.equal(isDuplicate(a, b), true);
  assert.equal(isDuplicate(a, { ...b, url: "https://example.com/x", teamIds: ["t2"] }), false);
  const highlights = (e: string, teams: string[], h: string) => story(h, { eventId: e, teamIds: teams, type: "Media" });
  assert.equal(isDuplicate(highlights("1", ["t1", "t2"], "Team 1 vs. Celta Vigo - Game Highlights"), highlights("2", ["t2", "t3"], "Celta Vigo vs. Team 3 - Game Highlights")), false);
  assert.equal(rank([a, { ...a }]).length, 1);
});

test("very old stories and ones with no link are dropped", () => {
  assert.deepEqual(rank([story("Old", { published: "2027-01-01T00:00:00Z" }), story("No link", { url: "" })]), []);
});

test("a story shared by several leagues appears once on the main page", () => {
  const shared = story("Europe's best teams");
  const own = story("Local news");
  const [first, second] = withoutRepeats([{ news: [shared] }, { news: [shared, own] }] as LeagueData[]);
  assert.deepEqual([first.news.length, second.news.map(a => a.headline)], [1, ["Local news"]]);
});

test("a shared story still shows when the first league has no room for it", () => {
  const shared = story("Shared story");
  const six = Array.from({ length: 6 }, (_, i) => story(`Own story ${i}`));
  const [first, second] = withoutRepeats([{ news: [...six, shared] }, { news: [shared] }] as LeagueData[]);
  assert.deepEqual([first.news.length, second.news.map(a => a.headline)], [6, ["Shared story"]]);
});

test("highlight videos and off-field stories about race teams wait behind football news", () => {
  assert.deepEqual(rank([
    story("Team 1 vs. Team 2 - Game Highlights", { eventId: "big", teamIds: ["t1", "t2"], type: "Media" }),
    story("Police called to Team 1's training ground", { teamIds: ["t1"] }),
    story("Team 1 manager on the title race", { teamIds: ["t1"] }),
  ]), ["Team 1 manager on the title race", "Police called to Team 1's training ground", "Team 1 vs. Team 2 - Game Highlights"]);
});

test("transfer talk, other competitions and outdated table claims don't lead", () => {
  assert.deepEqual(rank([
    story("Striker would be a transformative signing for Team 1", { eventId: "big", teamIds: ["t1"], type: "Media" }),
    story("Team 2 win Intercontinental Cup", { teamIds: ["t2"] }),
    story("Team 1 go 11 points clear", { teamIds: ["t1"], published: "2027-03-05T20:00:00Z" }),
    story("Team 1 charges: club awaits verdict", { teamIds: ["t1"] }),
  ]).slice(0, 1), ["Team 1 charges: club awaits verdict"]);
});

test("the main page leaves out old stories and a fourth one about the same team", () => {
  const about = (i: number) => story(`Team 1 story ${i}`, { teamIds: ["t1"] });
  const old = story("Old general story", { published: "2027-02-25T09:00:00Z" });
  const report = story("Old report on a listed match", { eventId: "big", published: "2027-02-25T09:00:00Z" });
  const [league] = withoutRepeats([{ news: [about(1), about(2), about(3), about(4), old, report, story("Rating the ugliest sweaters"), story("Team 2 go 11 points clear", { published: "2027-03-05T20:00:00Z" })], latestResults: results }] as LeagueData[], now);
  assert.deepEqual(league.news.map(a => a.headline), ["Team 1 story 1", "Team 1 story 2", "Team 1 story 3", "Old report on a listed match"]);
});
