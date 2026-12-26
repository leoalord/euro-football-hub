import type { Article, CupSchedule } from "@shared/schema";
import { parseEvent } from "./domestic-cups";
import { isDuplicate } from "./news";

const cupNames: Record<string, RegExp> = {
  "uefa.champions": /champions league|\bucl\b/i,
  "uefa.europa": /europa league|\buel\b/i,
  "uefa.europa.conf": /conference league|\buecl\b/i,
  "eng.fa": /\bFA Cup\b/i,
  "eng.league_cup": /carabao|league cup|EFL cup/i,
  "ger.dfb_pokal": /dfb[ -]?pokal|german cup/i,
  "ita.coppa_italia": /coppa italia|italian cup/i,
  "esp.copa_del_rey": /copa del rey|spanish cup/i,
  "fra.coupe_de_france": /coupe de france|french cup/i,
};

// ESPN also tags transfers and league stories with every cup a club plays in.
export function cupStory(slug: string, article: any) {
  const leagues = (article.categories ?? []).filter((tag: any) => tag.type === "league" && tag.description !== "Soccer");
  return leagues.length <= 1 || cupNames[slug]?.test(`${article.headline} ${article.description}`);
}

export function cupHeadlines(articles: Article[], now = Date.now()) {
  const recent = articles.filter(a => a.id && a.headline && /^https?:\/\//.test(a.url) &&
    Date.parse(a.published) >= now - 60 * 86_400_000 && Date.parse(a.published) <= now)
    .sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const news: Article[] = [];
  for (const article of recent) {
    if (!news.some(other => isDuplicate(other, article))) news.push(article);
  }
  return news;
}

// Season events are deduplicated and ordered by kickoff before entering the cache.
export function cupSchedule(events: any[], readAt: string): CupSchedule {
  const schedule: CupSchedule = { readAt, fixtures: [], results: [] };
  for (const event of events) {
    const parsed = parseEvent(event);
    if (!parsed) continue;
    const { state, ...match } = parsed;
    if (state === "finished") schedule.results.push(match);
    else if (state === "live" || state === "scheduled") schedule.fixtures.push(match);
  }
  schedule.results.reverse();
  return schedule;
}
