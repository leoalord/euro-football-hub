import test from "node:test";
import assert from "node:assert/strict";
import { applyDecisions, HAND_NOTES, mergeNotes, reviewNotes, tableLine, type Decision, type SavedNote } from "./notes.ts";

// Made-up decisions and pages
const now = new Date("2027-01-10T09:00Z");
const page = "https://www.bbc.com/sport/football/articles/ruling";
const pages = new Set(["bbc.com/sport/football/articles/ruling"]);
const teams = { "eng.1": ["Manchester City", "Everton"], "fra.1": ["Marseille"] };
const start = () => mergeNotes(HAND_NOTES, []);
const decide = (d: Partial<Decision>): Decision => ({
  note: 1, action: "keep", league: "eng.1", team: "Manchester City", column: "relegation", text: "", source_url: page, ...d,
});
const apply = (decisions: Decision[], notes = start()) => {
  const r = applyDecisions(notes, decisions, pages, teams, now);
  r.changes.forEach(c => c.apply());
  return { notes: r.result(), dropped: r.dropped };
};

test("a note is renewed only near its end, and only with a page that confirms it", () => {
  const ending = () => start().map((n, i) => (i ? n : { ...n, until: "2027-01-11" }));
  const untils = (d: Decision[], notes = ending()) => apply(d, notes).notes.map(n => n.until);
  assert.deepEqual(untils([decide({}), decide({ note: 2 })]), ["2027-01-17T09:00:00.000Z", "2027-06-30"]);
  assert.deepEqual(untils([decide({ source_url: null })]), ["2027-01-11", "2027-06-30"]);
  assert.deepEqual(untils([decide({})], start()), ["2027-01-20", "2027-06-30"]);
});

test("the agent is told that Marseille's missing point is the site's own doing", () => {
  const team = { teamName: "Marseille", points: 26, wins: 8, draws: 3 } as any;
  const league = (notes: any[]) => ({ slug: "fra.1", insights: { notes } }) as any;
  assert.match(tableLine(team, league([HAND_NOTES[1]])), /27 points on ESPN \(matches results\); this site shows 26/);
  // Once ESPN applies it the note is gone and the table itself differs
  assert.equal(tableLine(team, league([])), "Marseille, 26 points on ESPN (differs from results)");
});

test("a note can be reworded, removed or added with a page that was read", () => {
  const text = "Manchester City were docked points on Jan 9.";
  const { notes } = apply([
    decide({ action: "rewrite", text }), decide({ action: "remove", note: 2 }),
    decide({ action: "add", note: null, team: "Everton", text: "Everton were charged on Jan 8." }),
  ]);
  assert.deepEqual(notes.map(n => [n.teamName, !!n.removed, !!n.byAi]), [["Manchester City", false, true], ["Marseille", true, false], ["Everton", false, true]]);
  const merged = mergeNotes(HAND_NOTES, notes);
  assert.equal(merged[0].text, text);
  assert.equal(merged.length, 3);
  // Editing the note by hand overrules the agent
  assert.equal(mergeNotes([{ ...HAND_NOTES[0], text: "New" }], notes)[0].text, "New");
});

test("a change without a real source, or that would reword a deduction, is dropped", () => {
  const { notes, dropped } = apply([
    decide({ action: "rewrite", text: "Manchester City won.", source_url: "https://www.bbc.com/invented" }),
    decide({ action: "rewrite", note: 2, text: "Marseille were docked nine points." }),
    decide({ action: "add", note: null, team: "Leeds", text: "Leeds were charged." }),
    decide({ action: "add", note: null, text: "Manchester City were charged again." }),
    decide({ action: "remove", note: 9 }),
  ]);
  assert.deepEqual(notes, start());
  assert.equal(dropped.length, 5);
});

test("an added note disappears a week after its last check", () => {
  const added: SavedNote = { slug: "eng.1", teamName: "Everton", column: "points", text: "Everton were charged.", url: page, until: "2027-01-09T09:00:00.000Z", byAi: true };
  assert.equal(apply([], mergeNotes(HAND_NOTES, [added])).notes.length, HAND_NOTES.length);
});

test("a change is published only if the second check opens the page and agrees", async t => {
  process.env.OPENAI_API_KEY = "stub";
  const reply = (json: object, urls: string[]) => ({ status: "completed", output: [
    { type: "web_search_call", action: { type: "search", sources: urls.map(url => ({ url })) } },
    { type: "message", content: [{ type: "output_text", text: JSON.stringify(json) }] },
  ] });
  const text = "Manchester City were docked points on Jan 9.";
  const run = async (verdict: object) => {
    const replies = [reply({ decisions: [decide({ action: "rewrite", text })] }, [page]), verdict];
    const mock = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(replies.shift())));
    const { notes } = await reviewNotes({}, teams, now);
    assert.equal(mock.mock.callCount(), 2);
    mock.mock.restore();
    return notes[0].text;
  };
  assert.equal(await run(reply({ supported: [1] }, [page])), text);
  assert.equal(await run(reply({ supported: [] }, [page])), HAND_NOTES[0].text);
  assert.equal(await run(reply({ supported: [1] }, [])), HAND_NOTES[0].text);
  delete process.env.OPENAI_API_KEY;
});

test("nothing is asked or saved when the earlier notes can't be read", async t => {
  process.env.DATABASE_URL = "postgres://nobody@127.0.0.1:1/none"; // nothing listens there
  const mock = t.mock.method(globalThis, "fetch", async () => { throw new Error("should not be called"); });
  await assert.rejects(reviewNotes({}, teams, now));
  assert.equal(mock.mock.callCount(), 0);
  process.env.DATABASE_URL = "";
});
