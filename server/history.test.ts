import test from "node:test";
import assert from "node:assert/strict";
import { snapshotRows } from "./history.ts";

test("missing chances are saved as empty, not zero", () => {
  const team = { teamId: "1", teamName: "A", rank: 1, points: 3, gamesPlayed: 1, titleChance: { pct: 0.5, label: "<1%", upperBound: true } };
  const [row] = snapshotRows({ slug: "eng.1", standings: [team], oddsReadAt: "2026-12-25T10:00:00Z" } as any, "2026-12-25");
  assert.equal(row.titleLabel, "<1%");
  assert.equal(row.relegationPct, null);
  assert.equal(row.day, "2026-12-25");
});
