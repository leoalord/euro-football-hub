# Euro Football Hub: plan

Drafted 25 December 2026 from two independent reviews (Claude and Codex GPT-6.3-Astra). Status: awaiting approval, nothing built yet.

## Rules for every step

- Every team in every league is shown, with a title chance and a relegation chance.
- Nothing invented. If a number has no reliable source, show a dash.
- Every number carries its sources and the time they were read.
- "Relegated", "champions" and "qualified" appear only when mathematically or officially confirmed.

## Step 1: Show every team and remove false information (no database needed)

- [ ] One complete table per league (96 teams) in place of the title and relegation panels. Chances go on every row, `<1%` when tiny.
- [ ] Delete the hardcoded title odds (`server/espn.ts`, `FALLBACK_TITLE_ODDS`).
- [ ] Remove cup match percentages derived from tournament-winner odds (`server/domestic-cups.ts`, and `deriveImpliedAdvance` in `server/european-cups.ts`). Show real match odds or nothing.
- [ ] Fix labels: Serie A's bottom three read "Relegated" with 22 games left; German and French playoff places are treated inconsistently.
- [ ] Stop serving old data as current. `server/cache.ts` returns expired data indefinitely when a source is down. Show the true age of each source.
- [ ] Cups: a live second leg can be treated as finished, a single-match final cannot be marked complete from its score alone, a settled winner market marks the champion as eliminated, and teams lose their badge between rounds.
- [ ] Pin Kalshi requests to this season, read all pages, and replace partial-name matching with a fixed team list.
- [ ] Fix the TypeScript errors, and run tests and type checks before deployment.

Done when: all 96 teams appear with both chances or a dash, and tests cover each fix using captured live data.

## Step 2: Start saving history (Neon)

Start as early as possible, because past odds cannot be recovered later.

- Needs `DATABASE_URL` (Neon's connection string, not an API key) in `.env` and in Railway's variables. `.env` is already ignored by git.
- Tables: `teams` and `team_aliases`, `fixtures`, `standings_snapshots`, `source_prices`, `forecasts`, `events`, `reports`.
- Save chances four times a day, match odds shortly before kickoff, and final results once confirmed.
- Write in batches. Checking the database every five minutes would keep it awake constantly and could use up the free monthly compute allowance.
- The site must keep working if the database is unavailable.

## Step 3: One averaged chance per team

| Source | Title | Relegation | Status |
|---|---|---|---|
| Our season simulator | All teams | All teams | Prototype works |
| Kalshi | All teams | All teams, many thinly traded | In use |
| Polymarket | Main contenders | Only Man City found | Tested |
| Opta | Published articles only | Published articles only | Manual cross-check, no feed found |
| Bookmaker season odds | To investigate | To investigate | Probably needs a paid licence |

- Kalshi and Polymarket nearly always agree, so they count as one vote: average them, then average that 50/50 with the simulator.
- 50/50 is a starting point. Adjust it only once saved history shows which source is more accurate.
- Remove each market's built-in margin. Title chances must total 100% per league. Relegation must total the number of places, including playoff risk.
- With no real bid in a market, use the simulator and label the number "one source".
- Flag "sources disagree" when the gap is 10 points or more.
- Model pending rulings as explicit scenarios. Man City: 48% relegation on Kalshi, 0% in the simulator, because the simulator does not know about a possible deduction. Averaging those to 24% would be wrong.
- Keep the backtest as an automated check. Prototype on 40 past league seasons, mid-season: title favourite right 35 of 40, against 29 of 40 for the current leader.

## Step 4: Redesign

- Home: top story, "Since your last visit", then all five full tables.
- League: race tracker (each team's chances through the season, with key results marked), full table, and source detail when a row is opened.
- Cups: latest results, next fixtures and who is still in, with a bracket on desktop and a list on phones.
- Phone: position, full team name, points and both chances. Everything else opens on tap.
- Look: printed league-table style. Remove the Perplexity credit, the 25-plus unused fonts and most card boxes. Minimum text size 12px, form shown as W/D/L letters as well as colour, and zoom enabled.

## Step 5: What changed, and why

- Code, not AI, detects upsets (against saved pre-match odds), swings of 5 points or more, cup exits and zone changes.
- An AI model writes the explanation from those facts and linked articles only. Every name, score and percentage is checked against the database before publishing.
- If no cause is supported, it says "no clear cause".
- Delivery: on the site first, then a morning email on days when something happened and a Monday roundup.

## Step 6: Visitors and revenue

- Umami is already installed on the live site. Check its dashboard for existing numbers, exclude the owner's own devices, and confirm that league and cup page views are counted.
- Measure outside visitors per week, how many return, where they come from and which leagues they open.
- Before earning money: confirm the rights to ESPN data, club crests, odds data and news. Free access does not imply commercial permission.
- Order to try: supporter tips, a sponsored weekly briefing, then paid alerts. Hold off on betting or prediction-market affiliate links: they carry age, location and disclosure rules, and they undermine trust in the site's odds.
