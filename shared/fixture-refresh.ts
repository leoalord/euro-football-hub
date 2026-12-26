/** A kickoff is a prompt to check the source, never evidence of a final score. */
const MINUTE = 60_000;
export const RESULT_DELAY = 120 * MINUTE;
const RETRY = 5 * MINUTE;

type Fixture = { date: string; status: string; timeTbc?: boolean };

// One alarm for the whole list. A final before the deadline still gets the two-hour check.
// Retry unresolved fixtures until four hours after kickoff, then rely on regular polling.
export function scheduleFixtureChecks(fixtures: Fixture[], refresh: () => void) {
  const times = new Map<number, boolean>();
  const plannedAt = Date.now();
  for (const match of fixtures) {
    if (match.timeTbc) continue;
    const pending = /scheduled|^pre\b|progress|half|delay/i.test(match.status);
    if (!pending && !/full|final/i.test(match.status)) continue;
    const due = Date.parse(match.date) + RESULT_DELAY;
    if (!Number.isFinite(due) || due + (pending ? RESULT_DELAY : 0) <= plannedAt) continue;
    times.set(due, pending || !!times.get(due));
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  function arm() {
    const now = Date.now();
    let next = Infinity;
    for (const [due, pending] of times) {
      if (!pending && now >= due) continue;
      const retries = now < due ? 0 : Math.floor((now - due) / RETRY) + 1;
      const check = due + retries * RETRY;
      if (check <= due + RESULT_DELAY) next = Math.min(next, check);
    }
    if (!Number.isFinite(next)) return;
    // Cup calendars can extend beyond the maximum signed 32-bit timeout.
    timer = setTimeout(() => {
      arm();
      if (Date.now() >= next) refresh();
    }, Math.min(next - now, 2_147_483_647));
    timer.unref?.();
  }
  arm();
  return () => clearTimeout(timer);
}
