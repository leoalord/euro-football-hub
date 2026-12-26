import type { CupMatch, Match } from "@shared/schema";

/** Feed in completed games for one competition, newest first. */
export function recentFormByTeam(results: (Match | CupMatch)[]) {
  const forms = new Map<string, string>();
  const add = (id: string, difference: number) => {
    const form = forms.get(id) ?? "";
    if (id && form.length < 5) forms.set(id, form + (difference > 0 ? "W" : difference < 0 ? "L" : "D"));
  };
  for (const { homeTeam, awayTeam } of results) {
    if (homeTeam.score == null || awayTeam.score == null) continue;
    const difference = homeTeam.score - awayTeam.score;
    if (!Number.isFinite(difference)) continue;
    add(homeTeam.id, difference);
    add(awayTeam.id, -difference);
  }
  return forms;
}
