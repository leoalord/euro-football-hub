import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fetchKalshiMarkets, isCurrentSeasonMarket, isEliminatedMarket, marketChance } from "./kalshi-client.ts";
import { extractOdds } from "./match-odds.ts";
import { sameTeam } from "./team-names.ts";

const mkt = (last: string, bid: string, ask: string, volume = "5000") =>
  ({ last_price_dollars: last, yes_bid_dollars: bid, yes_ask_dollars: ask, volume_fp: volume, status: "active" });
const label = (m: any) => marketChance(m)?.label;

test("the last trade counts only inside the live quotes", () => {
  assert.equal(label(mkt("0.9100", "0.8900", "0.9100")), "91%");
  assert.equal(label(mkt("0.2600", "0.1300", "0.2300")), "18%");
  assert.equal(label(mkt("0.0000", "0.0200", "0.1100")), "7%");
  assert.equal(label(mkt("0.1900", "0.2500", "0.3000")), "28%");
});

test("a market with no buyers gives a ceiling or nothing", () => {
  assert.equal(label(mkt("0.0100", "0.0000", "0.0100")), "<1%");
  assert.equal(label(mkt("0.3000", "0.0000", "0.0700")), "<7%");
  assert.equal(marketChance(mkt("0.3000", "0.0000", "0.4000")), null);
  assert.equal(marketChance(mkt("0.4200", "0.0000", "0.0000")), null);
  assert.equal(marketChance({}), null);
});

test("wide markets are dropped and thin ones flagged", () => {
  assert.equal(marketChance(mkt("0.3000", "0.1000", "0.6000")), null);
  assert.equal(marketChance(mkt("0.5000", "0.4900", "0.5100", "12"))?.thin, true);
  assert.equal(marketChance(mkt("0.5000", "0.4900", "0.5100"))?.thin, undefined);
  // An upper limit nobody has traded at is just as rough
  assert.deepEqual(marketChance(mkt("0.0000", "0.0000", "0.0400", "0")), { pct: 2, label: "<4%", upperBound: true, thin: true });
  assert.equal(marketChance(mkt("0.0000", "0.0000", "0.0400"))?.thin, undefined);
});

test("only this season's markets are used, across every page", async () => {
  const now = new Date("2026-12-25");
  assert.ok(isCurrentSeasonMarket({ event_ticker: "KXPREMIERLEAGUE-27" }, now));
  assert.ok(!isCurrentSeasonMarket({ event_ticker: "KXPREMIERLEAGUE-26" }, now));

  const realFetch = globalThis.fetch;
  const cursors: string[] = [];
  globalThis.fetch = (async (url: string) => {
    const cursor = new URL(url).searchParams.get("cursor") || "";
    cursors.push(cursor);
    return Response.json(cursor ? { markets: [{ event_ticker: "OLD-1" }, { id: 2 }], cursor: "" } : { markets: [{ id: 1 }], cursor: "p2" });
  }) as typeof fetch;
  try {
    assert.equal((await fetchKalshiMarkets("X", { currentSeasonOnly: false })).length, 3);
    assert.deepEqual(cursors, ["", "p2"]);
    globalThis.fetch = (async () => new Response("", { status: 500 })) as typeof fetch;
    await assert.rejects(fetchKalshiMarkets("X", { retries: 0 }), "a source failure must not look like an empty market");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the cup winner's settled market is not an elimination", () => {
  assert.ok(isEliminatedMarket({ status: "finalized", result: "no" }));
  assert.ok(!isEliminatedMarket({ status: "finalized", result: "yes" }));
});

test("every captured cup market matches exactly one ESPN team", () => {
  const cups = JSON.parse(fs.readFileSync("server/fixtures/cup-names.json", "utf-8"));
  for (const [cup, { espn, kalshi }] of Object.entries<any>(cups)) {
    for (const name of kalshi) {
      const matches = espn.filter((e: string) => sameTeam(e, name));
      assert.equal(matches.length, 1, `${cup}: ${name} matched ${JSON.stringify(matches)}`);
    }
  }
});

test("similar names never match", () => {
  for (const [a, b] of [["Paris", "Paris Saint-Germain"], ["Lille", "Lillestrom"], ["Inter", "Inter D'Escaldes"],
    ["Manchester City", "Manchester United"], ["Hamburg", "HEBC Hamburg"]]) {
    assert.ok(!sameTeam(a, b), `${a} / ${b}`);
  }
});

test("match percentages need all three prices and drop the margin", () => {
  const price = (odds?: string) => ({ close: { odds } });
  const full = extractOdds({ odds: [{ moneyline: { home: price("-185"), draw: price("+320"), away: price("+450") }, provider: { name: "DraftKings" } }] })!;
  assert.ok(Math.abs(full.homePct! + full.drawPct! + full.awayPct! - 100) <= 1);
  assert.equal(full.provider, "DraftKings");
  assert.equal(extractOdds({ odds: [{ moneyline: { home: price("-185"), away: price("+450") } }] })!.homePct, undefined);
  assert.equal(extractOdds({ odds: [null] }), undefined);
});
