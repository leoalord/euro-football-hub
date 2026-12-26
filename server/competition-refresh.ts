import { invalidate } from "./cache";
import { LEAGUES, type CompetitionChanges } from "@shared/schema";

interface FixtureState {
  id: string;
  date: string;
  status: string;
  timeTbc?: boolean;
  scores: unknown[];
}

interface Calendar {
  games: Map<string, { signature: string; start: number }>;
  checked: number;
  starts: number[];
}

const calendars = new Map<string, Calendar>();
const changes: CompetitionChanges = {};
const HOUR = 3_600_000;

// The browser checks this small in-memory index without contacting any data provider.
export function competitionChanges() {
  return changes;
}

export function updatePublished(slug: string, now = Date.now()) {
  changes[slug] = { ...changes[slug], update: now, news: now };
  invalidate([`news:${slug}`, ...(Object.hasOwn(LEAGUES, slug) ? [`league:${slug}`] : [])]);
}

// Observe successful source reads only. Read times and market movement aren't match news.
export function observeFixtures(slug: string, fixtures: FixtureState[], now = Date.now()) {
  const previous = calendars.get(slug);
  const games = new Map(fixtures.map(m => [m.id, {
    signature: JSON.stringify([m.date, m.status, !!m.timeTbc, ...m.scores]),
    start: Date.parse(m.date),
  }]));
  const starts = fixtures.filter(m => !m.timeTbc && /scheduled|^pre\b|progress|half|delay/i.test(m.status))
    .map(m => Date.parse(m.date)).filter(Number.isFinite);
  calendars.set(slug, { games, checked: now, starts });
  // League feeds slide by a day. Compare the overlap so an old result dropping
  // out or a distant fixture entering the window doesn't trigger a news request.
  const league = Object.hasOwn(LEAGUES, slug);
  const changed = previous && (
    [...games].some(([id, game]) => {
      const old = previous.games.get(id);
      return old ? old.signature !== game.signature : !league || game.start <= previous.checked + 24 * 24 * HOUR;
    }) ||
    [...previous.games].some(([id, game]) => !games.has(id) && (!league || game.start >= now - 60 * 24 * HOUR))
  );
  if (changed) invalidate([`news:${slug}`]);
  // Even a goalless live game needs a fresh read time to keep its live indicator.
  const live = fixtures.some(m => /progress|half/i.test(m.status) && Date.parse(m.date) <= now && now - Date.parse(m.date) < 4 * HOUR);
  if (changed || live) {
    changes[slug] = { ...changes[slug], fixtures: now, ...(changed && { news: now }) };
  }
}

export function needsFixtureCheck(slug: string, now = Date.now()) {
  const calendar = calendars.get(slug);
  // Discover new fixtures and moved kickoffs even during a competition break.
  return !calendar || now - calendar.checked >= 6 * HOUR ||
    calendar.starts.some(start => start <= now && now < start + 4 * HOUR);
}
