import assert from "node:assert/strict";
import { test } from "node:test";
import { worthShowing } from "../shared/chances";
import type { Chance } from "../shared/schema";

const pct = (n: number): Chance => ({ pct: n, label: `${n}%` });
const under = (n: number): Chance => ({ pct: n, label: `<${n}%`, upperBound: true });
const shown = (column: (Chance | undefined)[]) => column.filter(c => c && worthShowing(c, column)).map(c => c!.label);

test("a runaway leader's nearest rivals keep their small chances", () => {
  assert.deepEqual(shown([pct(92), pct(4), pct(4), under(1), under(2)]), ["92%", "4%", "4%"]);
});

test("small chances outside the top four are left out", () => {
  assert.deepEqual(shown([pct(46), pct(10), pct(5), pct(5), pct(3), pct(2), undefined]), ["46%", "10%", "5%", "5%"]);
});

test("every chance of 5% or more shows, however many there are", () => {
  assert.deepEqual(shown([pct(60), pct(50), pct(40), pct(30), pct(20), pct(5), pct(4)]).length, 6);
});
