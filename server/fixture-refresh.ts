import { scheduleFixtureChecks } from "@shared/fixture-refresh";
import { invalidate } from "./cache";

const plans = new Map<string, () => void>();

/** Use the full source schedule, including fixtures beyond the visible page. */
export function planFixtureRefresh(
  competition: string,
  fixtures: Parameters<typeof scheduleFixtureChecks>[0],
  keys: string[],
  fetchCompetition: () => Promise<unknown>,
) {
  plans.get(competition)?.();
  plans.set(competition, scheduleFixtureChecks(fixtures, () => {
    // Don't let an unexpired wrapper or scoreboard cache swallow this check.
    invalidate(keys);
    void fetchCompetition().catch(error => console.error(`[fixtures] ${competition} refresh failed`, error));
  }));
}
