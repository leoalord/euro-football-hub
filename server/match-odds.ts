import type { MatchOdds } from "@shared/schema";

/** American odds to raw implied probability (0-1), or null if unreadable. */
export function americanToImpliedProb(odds: string | undefined): number | null {
  if (!odds) return null;
  if (/^even$/i.test(odds.trim())) return 0.5;
  const n = parseInt(odds, 10);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? 100 / (n + 100) : Math.abs(n) / (Math.abs(n) + 100);
}

function favorite(home: number | null, away: number | null): string {
  if (home === null || away === null) return "unknown";
  if (Math.abs(home - away) < 0.05) return "toss-up";
  return home > away ? "home" : "away";
}

/**
 * Bookmaker odds from an ESPN competition. Percentages appear only when all
 * three outcomes are priced, because the margin can't be removed otherwise.
 */
export function extractOdds(comp: any): MatchOdds | undefined {
  const odds = comp?.odds?.[0];
  const ml = odds?.moneyline;
  if (!ml) return undefined;
  const homeMoneyline = ml.home?.close?.odds;
  const awayMoneyline = ml.away?.close?.odds;
  const drawMoneyline = ml.draw?.close?.odds;
  if (!homeMoneyline && !awayMoneyline) return undefined;

  const home = americanToImpliedProb(homeMoneyline);
  const draw = americanToImpliedProb(drawMoneyline);
  const away = americanToImpliedProb(awayMoneyline);
  const result: MatchOdds = {
    homeMoneyline,
    awayMoneyline,
    drawMoneyline,
    homeSpread: odds.pointSpread?.home?.close?.line,
    awaySpread: odds.pointSpread?.away?.close?.line,
    overUnder: odds.overUnder || undefined,
    favorite: favorite(home, away),
    provider: odds.provider?.displayName || odds.provider?.name || undefined,
    details: odds.details || undefined,
  };
  if (home !== null && draw !== null && away !== null) {
    const total = home + draw + away;
    result.homePct = Math.round((home / total) * 100);
    result.drawPct = Math.round((draw / total) * 100);
    result.awayPct = Math.round((away / total) * 100);
  }
  return result;
}
