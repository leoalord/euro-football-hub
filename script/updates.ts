/** npm run updates:plan            show when updates will run this month and next
 *  npm run updates:run -- eng.1    write the latest missing update now (costs a few cents)
 *  npm run updates:rewrite -- eng.1    write its newest saved update again */
import "../server/env";
import { fetchPlan, rewriteLatest, runUpdate, updateScopes } from "../server/updates";

const [command, scope] = process.argv.slice(2);
const when = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

async function main() {
  if (command === "run" || command === "rewrite") {
    if (!updateScopes.includes(scope)) throw new Error(`Choose one of: ${updateScopes.join(", ")}`);
    const wrote = command === "rewrite" ? await rewriteLatest(scope) : await runUpdate(scope, Date.now(), 14 * 24 * 60 * 60 * 1000);
    console.log(wrote ? "Update saved." : "Nothing to write: no finished games without an update, or a recent try is still cooling off.");
    return;
  }
  for (const s of updateScopes) {
    const upcoming = (await fetchPlan(s)).filter(p => p.dueAt > Date.now());
    console.log(`\n${s}: ${upcoming.length} updates`);
    for (const p of upcoming) console.log(`  ${when.format(p.dueAt)}, after ${p.gameIds.length} game${p.gameIds.length > 1 ? "s" : ""}`);
  }
}

main().then(() => process.exit(0), error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
