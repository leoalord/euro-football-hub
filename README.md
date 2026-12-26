# Euro Football Hub ⚽

A real-time dashboard tracking the top 5 European football leagues — Premier League, Bundesliga, Serie A, La Liga, and Ligue 1.

## Features

- **Title & European Places** — title contenders highlighted with gold trophy icon and betting odds (%), no duplication with European spots
- **Relegation Battle** — teams near the drop zone with gap-to-safety tracking
- **Form Indicators** — last 5 results (W/D/L dots) for every team
- **Competition Badges** — shows which teams are still in UCL, UEL, UECL, and domestic cups (FA Cup, DFB-Pokal, Coppa Italia, Copa del Rey, Coupe de France)
- **Betting Odds** — home, draw and away chances on upcoming matches, from DraftKings odds
- **Recent changes** — places gained or lost and meaningful moves in title and relegation chances, against a named day about a week earlier (needs saved history)
- **Results by importance** — the latest results (a whole round, or the new matches followed by the last round until enough new ones have finished) ranked within each round by surprise, effect on the races and drama, with a short reason taken from the data (`server/ranking.ts`)
- **Auto-refresh** — 5-minute cache during match hours and 30 minutes off-peak. The running server and open dashboards also check results two hours after each confirmed kickoff time, grouping simultaneous matches. Unresolved games get five-minute checks until four hours after kickoff, then normal polling continues. Only the source can confirm full time.
- **Cup tabs** — each cup card and detail page includes Overview, Results, Fixtures and News. Results and Fixtures share the season schedule. News loads when the tab opens.
- **League navigation** — the sticky links jump to each table on the dashboard. Existing links such as `#/league/ita.1` open that section directly. Expand the table for detailed statistics or switch between Overview, Results, Fixtures and News.

## Tech Stack

- **Frontend:** React 18 + Vite + Tailwind CSS + shadcn/ui
- **Backend:** Express 5 (Node.js)
- **Data:** ESPN public API (no auth needed) + BBC Sport RSS
- **Odds:** DraftKings (via ESPN) for matches, Kalshi for title and relegation chances

## Local Development

```bash
npm install
npm run dev
```

Opens on `http://localhost:5000`. The Express server handles both the API and the Vite dev server.

## Build

```bash
npm run build
npm start
```

Builds the React frontend and bundles the Express server into `dist/index.cjs`.

## Deployment

### Railway (Recommended — simplest)

Production: [euro-football-hub-production.up.railway.app](https://euro-football-hub-production.up.railway.app)

The Express server already reads `PORT` and binds `0.0.0.0`. Railway should build with `npm run build` and start with `npm start`. Optional: `UMAMI_URL` and `UMAMI_WEBSITE_ID` for analytics.

**Ship the current `main` from the dashboard**

1. Open the [Railway project](https://railway.com/project/1663f77e-efa1-4ddd-b892-e6f1746e5e1b?environmentId=6d54bd33-61a0-4eaf-8d94-e16dbb636bae)
2. Command Palette (`⌘K` / `Ctrl+K`) → **Deploy Latest Commit**
3. To restore push-to-`main` autodeploys: service **Settings → Source** → disconnect GitHub, reconnect `leoalord/euro-football-hub` on `main`, and enable Auto Deploy

**Or deploy from GitHub Actions (manual fallback)**

Pushes to `main` deploy through Railway's GitHub integration. If those autodeploys stop, use this workflow instead:

1. In Railway: Project Settings → Tokens → create a **project token**
2. In GitHub: repo **Settings → Secrets and variables → Actions** → add `RAILWAY_TOKEN`
3. If the service is not named `euro-football-hub`, add a repo Actions variable `RAILWAY_SERVICE` with the real name
4. Run **Deploy to Railway** from the Actions tab

### Render

1. Connect this repo to [Render](https://render.com)
2. Create a **Web Service**
3. Build command: `npm install && npm run build`
4. Start command: `npm start`
5. Deploy.

### Vercel

A `vercel.json` is included. Note that Vercel uses serverless functions, so the in-memory cache resets between cold starts. The app still works but may be slightly slower than Railway/Render since each cold start re-fetches from ESPN.

1. Connect this repo to [Vercel](https://vercel.com)
2. It should auto-detect the config from `vercel.json`
3. You may need to run `npm run build` locally first and commit the `dist/` folder, or adjust the build settings in Vercel's dashboard.

> **Recommendation:** Railway or Render are the better fit here because this is a long-running Express server with in-memory caching. Vercel's serverless model means every function invocation could be a cold start.

## Data Sources

- **Standings, matches, form, zones:** ESPN public API (`site.api.espn.com`)
- **Match odds:** DraftKings via ESPN (available for EPL, Bundesliga, Serie A, Ligue 1)
- **Title and relegation chances:** Kalshi prediction markets, read automatically (`server/kalshi.ts`). An asterisk marks one from low trading, and a chance without a reliable price shows as a dash. Chances under 5% are left blank unless they are among the four highest (`shared/chances.ts`)
- **News:** ESPN + BBC Sport RSS feed
- **Competition tracking:** ESPN scoreboard API scanned daily across domestic cups and European tournaments

No API keys required. All data sources are public.

## Usage numbers

The live site counts visits with Umami. The server adds its script only when `UMAMI_URL` and `UMAMI_WEBSITE_ID` are set, so local runs count nothing.

To see the numbers, open your Umami dashboard (the address in `UMAMI_URL`), choose this website, and look at:

- **Pages** for page views. Each `#/` page is counted automatically.
- **Events** for these actions. Open an event to see its details.

| Event | Sent when | Details |
|---|---|---|
| `league-jump` | a league is chosen in the top bar | `league` |
| `cup-page` | a cup page opens | `cup` |
| `news-click` | a news link is followed | `league`, `site` |
| `update-source-click` | a source link in an update is followed | `competition`, `site` |
| `panel-scroll` | a league's side panel is first scrolled, once per page view (wide screens) | `league` |
| `panel-open` | a league panel changes tabs | `league` |

Details hold only a league or cup name and a link's site, such as `espn.com`. If you add an event in `client/src/lib/analytics.ts`, update the privacy page too.

## Caching

The slow path used to be a cache miss on `/api/dashboard`: each visit could wait on hundreds of independent ESPN scoreboard calls (per-day, per-league, and the same European competitions scanned five times).

The server now:

1. **Serves stale data immediately** when the TTL expires, and refreshes ESPN/Kalshi in the background (stale-while-revalidate). Concurrent visitors share one in-flight fetch.
2. **Warms the cache on boot** and checks active competitions during matches. Idle schedules are checked every six hours for new dates. Open pages check a small change index once a minute and reload only affected competitions. Scores, match status, schedule changes and published updates invalidate only that competition’s headlines.
3. **Collapses ESPN fan-out** — match history is fetched in two-week ranges instead of one request per day, and cup/European remaining-team scans run once globally instead of once per league.
4. **Sends `Cache-Control: private, no-cache`** on API responses so browsers revalidate against the (now fast) server cache rather than keeping a long stale copy.
5. **Persists the last dashboard/league/cups payload in `localStorage`** so a revisit paints immediately while a background refetch runs.

TTL is still 5 minutes during typical European match hours (10:00–23:00 UTC) and 30 minutes off-peak. Prediction-market (Kalshi) payloads stay at 15–30 minutes and are not stored when a fetch returns empty, so a failed odds call can retry.

## Project Structure

```
├── client/src/          # React frontend
│   ├── pages/           # Dashboard + League Detail pages
│   ├── components/      # shadcn/ui components
│   └── hooks/           # Auto-refresh hook
├── server/              # Express backend
│   ├── espn.ts          # ESPN API layer, battle computation, odds
│   ├── routes.ts        # API endpoints
│   └── index.ts         # Server entry point
├── shared/              # Shared types (schema.ts)
└── dist/                # Build output (gitignored)
```

## Notes under the tables

Some things the numbers can't show, such as a pending ruling. The first ones are in `HAND_NOTES` in `server/notes.ts`. On the live server the update agent checks them once a day after 08:00 UTC, and can reword, remove or add one.

- A change needs a page on a trusted news site, confirmed by a second check. AI-written notes are labeled.
- Every note has an end date. In its last two days the agent can renew it for a week, but only with a page confirming it still holds. Otherwise it disappears.
- The agent never takes points off a team. A deduction ESPN's table leaves out still needs a person to add `deducted`. The agent can remove one that no longer holds.
- Editing a note in `HAND_NOTES` overrules the agent's version of it.
- Each check costs one or two paid OpenAI calls and counts toward the daily limit in `server/updates.ts`. It is saved in the `site_updates` table with the scope `notes`.

---

Built with [Perplexity Computer](https://www.perplexity.ai/computer)
