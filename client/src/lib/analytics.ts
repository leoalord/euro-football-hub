/**
 * Counts how the site is used through Umami, whose script the server adds on the live site only.
 * Send nothing but a league or cup name and a link's site: no team, headline, full address or person.
 */
declare global {
  interface Window {
    umami?: { track: (event: string, data?: Record<string, string>) => unknown };
  }
}

type UsageEvent =
  | ["league-jump" | "league-page" | "panel-scroll" | "panel-open", { league: string }]
  | ["cup-page", { cup: string }]
  | ["news-click", { league: string; site: string }]
  | ["update-source-click", { competition: string; site: string }];

/** Umami's script loads after the page, so early events wait here for a few seconds. */
let waiting: UsageEvent[] = [];
let tries = 0;

function send([event, data]: UsageEvent): void {
  try {
    Promise.resolve(window.umami?.track(event, data)).catch(() => {});
  } catch {
    // counting must never get in the way of the page
  }
}

function flush(): void {
  if (window.umami) {
    waiting.forEach(send);
    waiting = [];
  } else if (++tries < 10) {
    setTimeout(flush, 500);
  } else {
    waiting = []; // missing or blocked
  }
}

/** Does nothing when Umami is missing, blocked or failing. */
export function track(...event: UsageEvent): void {
  if (window.umami) return send(event);
  if (tries >= 10) return;
  waiting.push(event);
  if (waiting.length === 1) flush();
}

/** "https://www.espn.com/soccer/story/..." becomes "espn.com". */
export function linkSite(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
}
