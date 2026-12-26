import type { Chance } from "./schema";

const REALISTIC = 5; // percent
const NEAREST = 4;

/**
 * Whether a title or relegation chance is worth a place in the table: 5% or more, or one of the
 * column's four highest. Below 5%, an upper limit ("<2%") never counts: it says nobody is buying.
 */
export function worthShowing(chance: Chance, column: (Chance | undefined)[]): boolean {
  if (chance.pct >= REALISTIC) return true;
  if (chance.upperBound) return false;
  return column.filter(c => c && !c.upperBound && c.pct > chance.pct).length < NEAREST;
}
