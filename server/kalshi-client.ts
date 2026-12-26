/**
 * Centralized Kalshi API client with rate limiting and retry logic.
 * All Kalshi API calls across the app should go through this module
 * to avoid concurrent request rate-limiting (429 errors).
 */
import type { Chance } from "@shared/schema";
import { getFootballSeason } from "./season";

const KALSHI_BASE = "https://api.elections.kalshi.com/trade-api/v2";
const MIN_DELAY_MS = 500; // minimum delay between requests
const MAX_PAGES = 10;

// Global request queue to serialize Kalshi API calls
let requestQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const queued = requestQueue.then(async () => {
    await new Promise(r => setTimeout(r, MIN_DELAY_MS));
    return fn();
  });
  // Update queue head (don't let rejections break the chain)
  requestQueue = queued.catch(() => {});
  return queued;
}

async function fetchPage(seriesTicker: string, cursor: string, retries: number): Promise<any> {
  const params = new URLSearchParams({ limit: "200", series_ticker: seriesTicker });
  if (cursor) params.set("cursor", cursor);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${KALSHI_BASE}/markets?${params}`, {
        headers: { Accept: "application/json", "User-Agent": "EuroFootballHub/2.0" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error(`Kalshi API error: ${res.status} for ${seriesTicker}`);
      return await res.json();
    } catch (error) {
      if (attempt >= retries) throw error;
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}

/** Kalshi events end in the year the season finishes, e.g. KXPREMIERLEAGUE-27. */
export function isCurrentSeasonMarket(m: any, now = new Date()): boolean {
  const suffix = String(getFootballSeason(now).endYear).slice(-2);
  return String(m?.event_ticker || "").endsWith(`-${suffix}`);
}

/**
 * Every market in a series for the current season. Throws when Kalshi can't be
 * read, so callers can tell "no market exists" from "the source is down".
 */
export async function fetchKalshiMarkets(
  seriesTicker: string,
  { currentSeasonOnly = true, retries = 2 } = {},
): Promise<any[]> {
  return enqueue(async () => {
    const all: any[] = [];
    let cursor = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await fetchPage(seriesTicker, cursor, retries);
      all.push(...(data.markets || []));
      cursor = data.cursor || "";
      if (!cursor) break;
    }
    if (!currentSeasonOnly) return all;
    const current = all.filter(m => isCurrentSeasonMarket(m));
    if (all.length > 0 && current.length === 0) {
      console.warn(`[Kalshi] ${seriesTicker}: ${all.length} markets, none for this season`);
    }
    return current;
  });
}

export function isSettled(m: any): boolean {
  return m?.status === "finalized" || m?.status === "settled" || m?.status === "determined";
}

/** A settled winner market that resolved "no". The champion's resolves "yes". */
export function isEliminatedMarket(m: any): boolean {
  return isSettled(m) && m?.result === "no";
}

export function formatChance(pct: number): string {
  if (pct < 1) return "<1%";
  if (pct > 99) return ">99%";
  return `${Math.round(pct + 1e-9)}%`;
}

const MAX_USABLE_SPREAD = 0.2; // wider than 20 points tells us almost nothing
const MAX_UPPER_BOUND = 0.1;
const THIN_SPREAD = 0.1;
const THIN_VOLUME = 1000; // contracts ever traded

/**
 * What a Kalshi market actually supports saying about a team, or null.
 *
 * - The last trade counts only while it sits inside the live bid/ask. On thin
 *   markets it can be weeks old; otherwise the midpoint is used.
 * - With no bid, nobody is buying at any price, so the ask is only a ceiling:
 *   a 0-4c book says "under 4%", not 2%.
 * - No live quotes, or a very wide spread, means no usable number.
 */
export function marketChance(m: any): Chance | null {
  const num = (v: unknown) => {
    const n = parseFloat(String(v ?? ""));
    return Number.isFinite(n) ? n : 0;
  };
  if (!m || isSettled(m)) return null;
  const last = num(m.last_price_dollars);
  const bid = num(m.yes_bid_dollars);
  const ask = num(m.yes_ask_dollars);
  if (ask <= 0 || ask < bid) return null;

  const fewTrades = num(m.volume_fp ?? m.volume) < THIN_VOLUME;

  if (bid <= 0) {
    if (ask > MAX_UPPER_BOUND + 1e-9) return null;
    const ceiling = Math.max(1, Math.round(ask * 100));
    return { pct: ask * 50, label: `<${ceiling}%`, upperBound: true, ...(fewTrades && { thin: true }) };
  }

  const spread = ask - bid;
  if (spread > MAX_USABLE_SPREAD + 1e-9) return null;
  const price = last >= bid && last <= ask ? last : (bid + ask) / 2;
  const pct = Math.round(price * 10_000) / 100;
  const chance: Chance = { pct, label: formatChance(pct) };
  if (spread >= THIN_SPREAD - 1e-9 || fewTrades) chance.thin = true;
  return chance;
}

/** Whole-number probability, or null when the market has no usable price. */
export function marketProbability(m: any): number | null {
  const chance = marketChance(m);
  return chance && !chance.upperBound ? Math.round(chance.pct + 1e-9) : null;
}
