import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type { LeagueSlug, Match, StandingEntry } from "@shared/schema";
import type { SavedRow } from "./changes.ts";
import { closingOdds, isPriced } from "./closing-odds.ts";
import { currentTable, estimatedChances, lateGoal, latestRound, raceEdges, rankResults, rankUpcoming, splitBatches, surprise, tableBefore } from "./ranking.ts";

// Real tables, results and DraftKings closing odds from ESPN, read on 25 December 2026
const real = JSON.parse(fs.readFileSync("server/fixtures/rounds.json", "utf-8")) as
  Record<LeagueSlug, { standings: StandingEntry[]; finished: Match[]; scheduled: Match[] }>;
const slugs = Object.keys(real) as LeagueSlug[];
const name = (m: Match) => `${m.homeTeam.name} ${m.homeTeam.score}-${m.awayTeam.score} ${m.awayTeam.name}`;
const ranked = (slug: LeagueSlug, extra = {}) => rankResults({ slug, ...real[slug], ...extra });

// ---- Made-up league: 20 teams, two points between neighbors ----
const zones = (rank: number) => rank <= 4 ? "Champions League" : rank <= 6 ? "Europa League" : rank >= 18 ? "Relegation zone" : undefined;
const league = (pointsAt = (rank: number) => 60 - rank * 2, gamesRemaining = 10): StandingEntry[] =>
  Array.from({ length: 20 }, (_, i) => ({
    rank: i + 1, teamId: `t${i + 1}`, teamName: `Team ${i + 1}`, points: pointsAt(i + 1), gamesPlayed: 28, gamesRemaining, zone: zones(i + 1),
  }) as StandingEntry);
let id = 0;
function game(home: number, away: number, score: [number, number] | null, odds?: [number, number, number], date = "2027-03-06T15:00Z", extra = {}): Match {
  const side = (n: number, s: number | null) => ({ id: `t${n}`, name: `Team ${n}`, abbreviation: "", logo: "", score: s });
  return {
    id: `m${++id}`, date, status: score ? "Full Time" : "Scheduled",
    homeTeam: side(home, score?.[0] ?? null), awayTeam: side(away, score?.[1] ?? null),
    odds: odds && { homePct: odds[0], drawPct: odds[1], awayPct: odds[2] }, ...extra,
  };
}
const order = (finished: Match[], extra = {}) =>
  rankResults({ slug: "eng.1", standings: league(), finished, scheduled: [], ...extra });

test("the latest round has every match, once per team, in all five leagues", () => {
  const sizes = Object.fromEntries(slugs.map(s => {
    const round = latestRound(real[s].finished, real[s].standings.length);
    assert.equal(new Set(round.flatMap(m => [m.homeTeam.id, m.awayTeam.id])).size, real[s].standings.length, s);
    return [s, ranked(s).length];
  }));
  assert.deepEqual(sizes, { "eng.1": 10, "ger.1": 9, "ita.1": 10, "esp.1": 10, "fra.1": 9 });
});

test("real results come out biggest first", () => {
  const top = (s: LeagueSlug) => name(ranked(s)[0]);
  assert.equal(top("eng.1"), "Brentford 1-4 Newcastle United");
  assert.equal(top("fra.1"), "Brest 0-1 Troyes");
  // A 73% favorite winning a mismatch 5-1 is a big score but not big news
  const italy = ranked("ita.1").map(name);
  assert.ok(italy.indexOf("AS Roma 0-3 Juventus") < italy.indexOf("Lecce 1-5 Internazionale"));
  // An expected win for a side 80% likely to get it stays low
  assert.ok(ranked("esp.1").map(name).indexOf("Deportivo 0-3 Real Madrid") >= 8);
  for (const s of slugs) {
    const scores = ranked(s).map(m => m.importance!);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  }
});

test("a slight favorite losing is not a shock, a long shot winning is", () => {
  const slight = surprise(game(9, 10, [0, 1], [38, 27, 35]))!;
  assert.deepEqual(slight, { value: 0, reason: undefined });
  const shock = surprise(game(9, 10, [0, 1], [68, 18, 14]))!;
  assert.equal(shock.reason, "Shock: Team 10 won with a 14% pre-match chance");
  assert.ok(shock.value > 0.7);
  assert.deepEqual(order([game(9, 10, [0, 1], [38, 27, 35]), game(11, 12, [0, 1], [68, 18, 14])]).map(m => m.awayTeam.name), ["Team 12", "Team 10"]);
});

test("a draw counts as a surprise only against a clear favorite", () => {
  assert.equal(surprise(game(1, 20, [1, 1], [80, 12, 8]))!.reason, "Team 1 held to a draw despite an 80% pre-match win chance");
  assert.equal(surprise(game(1, 20, [1, 1], [45, 28, 27]))!.value, 0);
});

test("missing or partial odds give no surprise and no surprise reason", () => {
  assert.equal(surprise(game(1, 2, [0, 3])), undefined);
  assert.equal(surprise({ ...game(1, 2, [0, 3]), odds: { homePct: 60, awayPct: 20 } }), undefined);
  const all = order([game(1, 2, [0, 3]), game(18, 17, [1, 0]), game(9, 10, [2, 2])]);
  assert.ok(all.every(m => Number.isFinite(m.importance) && m.reason?.kind !== "surprise"));
});

test("losing one match's odds never lifts it far, or to the top", () => {
  for (const s of slugs) {
    const full = ranked(s).map(m => m.id);
    for (const matchId of full) {
      const finished = real[s].finished.map(m => (m.id === matchId ? { ...m, odds: undefined } : m));
      const [was, is] = [full.indexOf(matchId), ranked(s, { finished }).findIndex(m => m.id === matchId)];
      assert.ok(was - is <= 3 && (is > 0 || was === 0), `${s} ${matchId} went from ${was} to ${is}`);
    }
  }
});

test("a favorite's routine win doesn't become news when its odds are missing", () => {
  const without = (s: LeagueSlug, home: string) => {
    const finished = real[s].finished.map(m => (m.homeTeam.name === home ? { ...m, odds: undefined } : m));
    return ranked(s, { finished }).findIndex(m => m.homeTeam.name === home);
  };
  assert.ok(without("ita.1", "Lecce") >= 5);
  assert.ok(without("eng.1", "Brighton & Hove Albion") >= 4);
  const guess = estimatedChances(game(20, 1, null), currentTable(league()));
  assert.ok(guess.away > guess.home);
  assert.ok(Math.abs(guess.home + guess.draw + guess.away - 1) < 1e-9);
});

test("when a new round has started, each result is explained by its own table", () => {
  // Real results, then one made-up next result added to the real table
  const next = (slug: LeagueSlug, home: string, away: string, score: [number, number], tableReadAt?: number) => {
    const { standings, finished } = real[slug];
    const team = (n: string) => standings.find(t => t.teamName === n)!;
    const side = (n: string, s: number) => ({ id: team(n).teamId, name: n, abbreviation: "", logo: "", score: s });
    const won = (us: number, them: number) => (us > them ? 3 : us === them ? 1 : 0);
    const table = standings.map(t => {
      const add = t.teamName === home ? won(...score) : t.teamName === away ? won(score[1], score[0]) : null;
      return add == null ? t : { ...t, points: t.points + add, gamesPlayed: t.gamesPlayed + 1, gamesRemaining: t.gamesRemaining! - 1 };
    }).sort((a, b) => b.points - a.points || a.rank - b.rank).map((t, i) => ({ ...t, rank: i + 1, zone: standings[i].zone }));
    const extra: Match = { id: "new", date: "2027-01-08T19:30Z", status: "Full Time", homeTeam: side(home, score[0]), awayTeam: side(away, score[1]) };
    return rankResults({ slug, standings: table, finished: [...finished, extra], tableReadAt });
  };
  const reason = (list: Match[], home: string) => list.find(m => m.homeTeam.name === home && m.id !== "new")!.reason?.text;
  assert.equal(reason(next("ger.1", "Borussia Dortmund", "Mainz", [3, 0]), "RB Leipzig"), "Borussia Dortmund lost top spot");
  // Freiburg were 1 point off the top after their win; after Dortmund's they are 3 off
  assert.ok(next("ger.1", "Borussia Dortmund", "Mainz", [3, 0]).every(m => m.id === "new" || !/ now /.test(m.reason?.text ?? "")));
  assert.doesNotMatch(reason(next("eng.1", "Aston Villa", "Leeds United", [1, 0]), "Chelsea") ?? "", /moved into/);
  // Two hours after kickoff the table may or may not have the new result, so nothing is said about any table
  const early = next("eng.1", "Coventry City", "Brentford", [0, 1], Date.parse("2027-01-08T21:33Z"));
  assert.ok(early.every(m => !m.reason || ["surprise", "late"].includes(m.reason.kind)));
  assert.ok(early.every(m => !/apart|clear|points/.test(m.reason?.text ?? "")));
});

test("a match that may have ended since the list was read stops claims about the table", () => {
  const { standings, finished } = real["eng.1"];
  const readAt = Date.parse("2027-01-08T21:30Z");
  const run = (live: Match[]) => rankResults({ slug: "eng.1", standings, finished, live, tableReadAt: readAt }).some(m => m.reason?.kind === "table");
  assert.equal(run([]), true);
  assert.equal(run([game(1, 2, [1, 0], undefined, "2027-01-08T19:30Z")]), false);
  assert.equal(run([game(1, 2, [0, 0], undefined, "2027-01-08T21:00Z")]), true);
});

test("gaps say they are measured over the round, not at kickoff", () => {
  // Leverkusen won the day before, so Freiburg were 4 behind at kickoff but 3 behind when the round began
  const freiburg = ranked("ger.1").find(m => m.homeTeam.name === "SC Freiburg")!;
  assert.equal(freiburg.reason!.text, "Winner at 90+4'. SC Freiburg now 1 point off the top, 3 before the round");
});

test("nothing is said about the lead until everyone has played", () => {
  // Lazio play on Saturday, Inter on Sunday (made-up scores on the real table)
  const { standings, finished } = real["ita.1"];
  const id = (n: string) => standings.find(t => t.teamName === n)!.teamId;
  const saturday = ([["Fiorentina", "Lazio"], ["Torino", "Venezia"], ["AS Roma", "Frosinone"], ["Cagliari", "Genoa"], ["Monza", "AC Milan"]] as const)
    .map(([h, a], i): Match => ({
      id: `s${i}`, date: "2027-01-02T14:00Z", status: "Full Time",
      homeTeam: { id: id(h), name: h, abbreviation: "", logo: "", score: 1 }, awayTeam: { id: id(a), name: a, abbreviation: "", logo: "", score: 1 },
    }));
  const played = new Set(saturday.flatMap(m => [m.homeTeam.id, m.awayTeam.id]));
  const table = standings.map(t => (played.has(t.teamId) ? { ...t, points: t.points + 1, gamesPlayed: t.gamesPlayed + 1 } : t))
    .sort((a, b) => b.points - a.points).map((t, i) => ({ ...t, rank: i + 1, zone: standings[i].zone }));
  const list = rankResults({ slug: "ita.1", standings: table, finished: [...finished, ...saturday] });
  assert.equal(list.length, 5);
  assert.ok(list.every(m => !/round \d|lead (grew|cut)/.test(m.reason?.text ?? "")));
});

test("a table with a missing row says nothing about any race", () => {
  const { finished, scheduled, standings } = real["eng.1"];
  const cut = standings.slice(1);
  assert.ok(rankUpcoming({ slug: "eng.1", standings: cut, finished, scheduled }).every(m => !m.reason));
  assert.ok(rankResults({ slug: "eng.1", standings: cut, finished }).every(m => !["table", "rivals", "position"].includes(m.reason?.kind ?? "")));
});

test("missing odds don't put a match first part-way through a round either", () => {
  for (const s of slugs) {
    const round = latestRound(real[s].finished, real[s].standings.length).sort((a, b) => a.date.localeCompare(b.date));
    for (let n = Math.ceil(round.length / 2); n <= round.length; n++) {
      const finished = round.slice(0, n);
      const standings = [...tableBefore(currentTable(real[s].standings), round.slice(n))].map((row, i) => {
        const t = real[s].standings.find(x => x.teamId === row.teamId)!;
        return { ...t, points: row.points, gamesPlayed: row.played, gamesRemaining: row.left, rank: i + 1, zone: real[s].standings[i].zone };
      });
      const list = (ms: Match[]) => rankResults({ slug: s, standings, finished: ms }).map(m => m.id);
      const full = list(finished);
      for (const m of finished) {
        const without = list(finished.map(x => (x === m ? { ...x, odds: undefined } : x)));
        assert.ok(without[0] !== m.id || full[0] === m.id, `${s} ${n} ${name(m)}`);
      }
    }
  }
});

test("points docked later leave older rounds alone and count in newer ones", () => {
  const { standings, finished } = real["fra.1"];
  const { teamId } = standings.find(t => t.teamName === "Marseille")!;
  const deductions = [{ teamId, points: 1, on: "2026-12-17" }];
  const psg = (list: Match[]) => list.find(m => [m.homeTeam.name, m.awayTeam.name].includes("Paris Saint-Germain"))!.reason?.text;
  assert.equal(psg(rankResults({ slug: "fra.1", standings, finished, deductions })), undefined); // true then, but it would argue with the 9 in today's table
  // Made-up next round: PSG draw, Marseille win, everyone else draws
  const team = (n: string) => standings.find(t => t.teamName === n)!;
  const play = (h: string, a: string, score: [number, number]): Match => ({
    id: h, date: "2027-01-03T15:00Z", status: "Full Time",
    homeTeam: { id: team(h).teamId, name: h, abbreviation: "", logo: "", score: score[0] },
    awayTeam: { id: team(a).teamId, name: a, abbreviation: "", logo: "", score: score[1] },
  });
  const others = standings.map(t => t.teamName).filter(n => !["Paris Saint-Germain", "Marseille", "Brest", "Lens"].includes(n));
  const round = [play("Lens", "Paris Saint-Germain", [1, 1]), play("Brest", "Marseille", [0, 1]), ...Array.from({ length: others.length / 2 }, (_, i) => i * 2).map(i => play(others[i], others[i + 1], [0, 0]))];
  const add = (id: string) => round.reduce((n, m) => {
    const [us, them] = m.homeTeam.id === id ? [m.homeTeam, m.awayTeam] : m.awayTeam.id === id ? [m.awayTeam, m.homeTeam] : [];
    return !us ? n : n + (us.score! > them!.score! ? 3 : us.score === them!.score ? 1 : 0);
  }, 0);
  const after = standings.map(t => ({ ...t, points: t.points + add(t.teamId), gamesPlayed: t.gamesPlayed + (round.some(m => [m.homeTeam.id, m.awayTeam.id].includes(t.teamId)) ? 1 : 0) }))
    .sort((a, b) => b.points - a.points).map((t, i) => ({ ...t, rank: i + 1, zone: standings[i].zone }));
  assert.equal(psg(rankResults({ slug: "fra.1", standings: after, finished: [...finished, ...round], deductions })), "Paris Saint-Germain's lead cut from 9 to 7 points over the round");
});

test("missing scores and incomplete tables give no claims and don't crash", () => {
  const { standings, finished } = real["eng.1"];
  const broken = finished.map(m => (m.homeTeam.name === "Brentford" ? { ...m, homeTeam: { ...m.homeTeam, score: null } } : m));
  const list = rankResults({ slug: "eng.1", standings, finished: broken });
  assert.equal(list.length, 10);
  assert.equal(list[9].homeTeam.name, "Brentford");
  assert.ok(list.every(m => !["table", "rivals", "position"].includes(m.reason?.kind ?? "")));
  const one = rankResults({ slug: "eng.1", standings: standings.slice(0, 1), finished });
  assert.ok(one.length > 0 && one.every(m => m.reason?.kind !== "table"));
});

test("a chance that moved against the result isn't given as its reason", () => {
  const { standings, finished } = real["ita.1"];
  const roma = standings.find(t => t.teamName === "AS Roma")!;
  const table = standings.map(t => (t === roma ? { ...t, titleChance: { pct: 12, label: "12%" } } : t));
  const saved = (titlePct: number): SavedRow[] => [{
    day: "2026-12-19", teamId: roma.teamId, rank: 4, points: roma.points, gamesPlayed: roma.gamesPlayed - 1, titlePct,
    titleLabel: `${titlePct}%`, relegationPct: null, relegationLabel: null, oddsReadAt: "2026-12-19T00:05:00Z",
  }];
  const reason = (pct: number) => rankResults({ slug: "ita.1", standings: table, finished, history: saved(pct) }).find(m => m.homeTeam.name === "AS Roma")!.reason;
  assert.notEqual(reason(6)?.kind, "chance"); // up after losing 3-0
  assert.equal(reason(20)?.text, "AS Roma title chance down 8 percentage points since Dec 19");
});

test("a result's reason never points the other way from the result", () => {
  for (const s of slugs) for (const m of ranked(s)) {
    const text = m.reason?.text ?? "";
    assert.doesNotMatch(text, /tiebreakers/);
    const [winner, loser] = m.homeTeam.score! > m.awayTeam.score! ? [m.homeTeam, m.awayTeam] : [m.awayTeam, m.homeTeam];
    if (m.homeTeam.score === m.awayTeam.score) continue;
    if (/moved into|went top/.test(text)) assert.ok(text.startsWith(winner.name), text);
    if (/dropped|lost top/.test(text)) assert.ok(text.startsWith(loser.name), text);
  }
  assert.equal(ranked("ita.1").find(m => m.homeTeam.name === "Fiorentina")!.reason!.text, "Fiorentina now level on points with 18th, 1 point clear before the round");
});

test("race results outrank mid-table ones that were just as likely", () => {
  const odds: [number, number, number] = [45, 28, 27];
  const spread = league(rank => [70, 69, 60, 59, 58, 57, 45, 44, 43, 42, 41, 40, 39, 38, 37, 36, 25, 24, 23, 22][rank - 1]);
  const names = order([game(10, 11, [1, 0], odds), game(17, 18, [1, 0], odds), game(1, 2, [1, 0], odds)], { standings: spread })
    .map(m => m.homeTeam.name);
  assert.equal(names[2], "Team 10");
});

test("the table before the round takes the results back out", () => {
  const table = league();
  const before = tableBefore(currentTable(table), [game(1, 2, [1, 1]), game(3, 4, [2, 0])]);
  const row = (n: number) => before.find(r => r.teamId === `t${n}`)!;
  assert.deepEqual([row(1).points, row(2).points, row(3).points, row(4).points], [57, 55, 51, 52]);
  assert.equal(row(1).left, 11);
  assert.equal(row(1).played, 27);
});

test("table moves are claimed only when points prove them", () => {
  // Team 4 (52) won and is clear of Team 5; before that it was three points worse off
  const moved = order([game(4, 12, [1, 0], [45, 28, 27])])[0];
  assert.deepEqual(moved.reason, { kind: "table", text: "Team 4 moved into the Champions League places" });
  // Level on points with the team below the line: only a tiebreaker separates them
  const level = league(rank => (rank === 5 ? 52 : 60 - rank * 2));
  assert.notEqual(order([game(4, 12, [1, 0], [45, 28, 27])], { standings: level })[0].reason?.text, "Team 4 moved into the Champions League places");
});

test("nothing is claimed about a table that may not include the result yet", () => {
  const finished = [game(4, 12, [1, 0], [45, 28, 27])];
  const [match] = order(finished, { tableReadAt: Date.parse("2027-03-06T16:55Z") });
  assert.notEqual(match.reason?.kind, "table");
  assert.notEqual(match.reason?.kind, "position");
  assert.notEqual(match.reason?.kind, "rivals");
  assert.equal(order(finished, { tableReadAt: Date.parse("2027-03-06T18:00Z") })[0].reason?.kind, "table");
});

test("a lone catch-up game doesn't hide the weekend, and a new full round replaces it", () => {
  const weekend = Array.from({ length: 10 }, (_, i) => game(i * 2 + 1, i * 2 + 2, [1, 0]));
  const wednesday = game(1, 3, [0, 0], undefined, "2027-03-10T20:00Z");
  assert.equal(latestRound([...weekend, wednesday], 20).length, 11);
  const next = Array.from({ length: 5 }, (_, i) => game(i * 2 + 1, i * 2 + 4, [1, 0], undefined, "2027-03-13T15:00Z"));
  assert.deepEqual(latestRound([...weekend, wednesday, ...next], 20).map(m => m.date), next.map(m => m.date));
});

test("a new round's results lead from the first one, until it replaces the last round", () => {
  const shock = game(1, 2, [0, 5], [90, 7, 3]);
  const weekend = [shock, ...Array.from({ length: 9 }, (_, i) => game(i * 2 + 3, i * 2 + 4, [1, 0]))];
  const saturday = [game(9, 11, [0, 0], [40, 30, 30], "2027-03-13T12:30Z"), game(1, 3, [2, 1], [30, 30, 40], "2027-03-13T15:00Z")];
  const list = order([...weekend, ...saturday]);
  assert.equal(list.length, 12);
  assert.deepEqual(new Set(list.slice(0, 2).map(m => m.id)), new Set(saturday.map(m => m.id)));
  assert.equal(list[2].id, shock.id);
  assert.deepEqual(list.map(m => !!m.earlierRound), [false, false, ...Array(10).fill(true)]);
  assert.ok(order(weekend).every(m => !m.earlierRound));
});

test("a midweek round is separate from the weekend before it", () => {
  const sunday = game(1, 2, [1, 0], undefined, "2027-03-07T20:00Z");
  const monday = game(5, 6, [1, 0], undefined, "2027-03-08T20:00Z");
  const tuesday = game(1, 5, [1, 0], undefined, "2027-03-09T20:00Z");
  assert.deepEqual(splitBatches([tuesday, sunday, monday]).map(b => b.length), [2, 1]);
});

test("chance moves count only when this was the team's one game in between", () => {
  const standings = league();
  standings[1].titleChance = { pct: 30, label: "30%" };
  const row = (gamesPlayed: number, extra = {}): SavedRow => ({
    day: "2027-03-06", teamId: "t2", rank: 2, points: 53, gamesPlayed, titlePct: 18, titleLabel: "18%",
    relegationPct: null, relegationLabel: null, oddsReadAt: "2027-03-06T00:05:00Z", ...extra,
  });
  const result = [game(2, 12, [1, 0], [60, 22, 18])];
  assert.equal(order(result, { standings, history: [row(27)] })[0].reason?.text, "Team 2 title chance up 12 percentage points since Mar 6");
  assert.notEqual(order(result, { standings, history: [row(26)] })[0].reason?.kind, "chance");
  assert.notEqual(order(result, { standings, history: [row(27, { oddsReadAt: "2027-03-06T15:30:00Z" })] })[0].reason?.kind, "chance");
  assert.notEqual(order(result, { standings, history: [row(27, { titlePct: null, titleLabel: null })] })[0].reason?.kind, "chance");
});

test("a relegation price far from the bottom of the table is not a result's doing", () => {
  const standings = league();
  standings[1].relegationChance = { pct: 60, label: "60%" };
  const history: SavedRow[] = [{
    day: "2027-03-06", teamId: "t2", rank: 2, points: 53, gamesPlayed: 27, titlePct: null, titleLabel: null,
    relegationPct: 20, relegationLabel: "20%", oddsReadAt: "2027-03-06T00:05:00Z",
  }];
  assert.notEqual(order([game(2, 12, [1, 0], [60, 22, 18])], { standings, history })[0].reason?.kind, "chance");
});

test("late goals are named only when they settled the match", () => {
  const goal = (team: string, clock: string) => ({ scoringPlay: true, team: { id: team }, clock: { displayValue: clock } });
  assert.deepEqual(lateGoal([goal("h", "10'"), goal("a", "50'"), goal("h", "90'+4'")], "h", 2, 1), { kind: "winner", clock: "90+4'" });
  assert.deepEqual(lateGoal([goal("h", "10'"), goal("a", "88'")], "h", 1, 1), { kind: "equalizer", clock: "88'" });
  // A late consolation, a comfortable win and goals that don't add up
  assert.equal(lateGoal([goal("h", "10'"), goal("h", "20'"), goal("a", "90'")], "h", 2, 1), undefined);
  assert.equal(lateGoal([goal("h", "10'"), goal("h", "87'"), goal("h", "89'")], "h", 3, 0), undefined);
  // Sassuolo 4-1 Parma: level until the 89th minute, then two more
  const sassuolo = real["ita.1"].finished.find(m => m.homeTeam.name === "Sassuolo" && m.homeTeam.score === 4)!;
  assert.deepEqual(lateGoal([goal("a", "20'"), goal("h", "68'"), goal("h", "89'"), goal("h", "90'+3'"), goal("h", "90'+5'")], "h", sassuolo.homeTeam.score!, sassuolo.awayTeam.score!), { kind: "winner", clock: "89'" });
  assert.equal(lateGoal([goal("h", "90'")], "h", 2, 1), undefined);
  assert.equal(lateGoal(undefined, "h", 0, 0), undefined);
});

test("next matches: rivals near a line first, and odds don't matter", () => {
  const scheduled = [game(9, 11, null, [40, 30, 30]), game(17, 18, null, [90, 6, 4]), game(12, 13, null)];
  const next = rankUpcoming({ slug: "eng.1", standings: league(), finished: [], scheduled });
  assert.equal(next[0].homeTeam.name, "Team 17");
  assert.equal(next[0].reason?.text, "Relegation rivals, 2 points apart");
  const bare = scheduled.map(m => ({ ...m, odds: undefined }));
  assert.deepEqual(rankUpcoming({ slug: "eng.1", standings: league(), finished: [], scheduled: bare }).map(m => m.id), next.map(m => m.id));
});

test("an empty or unfinished table doesn't break anything", () => {
  assert.deepEqual(rankResults({ slug: "eng.1", standings: [], finished: [], scheduled: [] }), []);
  assert.deepEqual(raceEdges([], "eng.1"), []);
  const start = league(() => 0, 38);
  const opening = rankUpcoming({ slug: "eng.1", standings: start.map(t => ({ ...t, gamesPlayed: 0 })), finished: [], scheduled: [game(1, 2, null), game(3, 4, null)] });
  assert.equal(opening.length, 2);
  assert.ok(opening.every(m => !m.reason), "no rivals before a ball is kicked");
});

test("closing odds come only from DraftKings' pre-match line", () => {
  const book = (providerId: string, home: string) => ({
    provider: { id: providerId, name: "X" },
    moneyline: { home: { close: { odds: home } }, draw: { close: { odds: "+275" } }, away: { close: { odds: "+250" } } },
  });
  assert.equal(closingOdds({ pickcenter: [book("200", "+30000"), book("100", "+105")] })!.homePct, 47);
  assert.equal(closingOdds({ pickcenter: [book("200", "+30000")] }), undefined);
  assert.equal(closingOdds({}), undefined);
  // Two of three prices are as good as none, so the full set is still looked up
  assert.equal(isPriced({ ...game(1, 2, [1, 0]), odds: { homePct: undefined, awayPct: 20, drawPct: 20 } }), false);
  assert.equal(isPriced(game(1, 2, [1, 0], [50, 30, 20])), true);
});
