import { competitionChanges, needsFixtureCheck } from "./competition-refresh";
import { cupSchedule, cupHeadlines } from "./cup-feed";
import { fetchSeasonEvents } from "./cup-events";
import type { Express, Response } from "express";
import type { Server } from "http";
import { LEAGUES, COMPETITIONS, DOMESTIC_CUP_CONFIG, EURO_CUP_CONFIG, leagueSlugs, type LeagueSlug } from "@shared/schema";
import { fetchAllLeagues, fetchLeagueData, fetchBBCNews, fetchNews } from "./espn";
import { fetchAllEuropeanCups, fetchEuropeanCupData } from "./european-cups";
import { fetchAllDomesticCups, fetchDomesticCupData } from "./domestic-cups";
import { fetchUpdates, updateScopes } from "./updates";
import { withoutRepeats } from "./news";
import { fetchHistory, historyEnabled, recordSnapshots } from "./history";

function setApiCacheHeaders(res: Response) {
  // Server memory cache is the source of truth; don't let browsers keep a
  // long stale-while-revalidate copy of /api/* (that hid the relegation fix).
  res.setHeader("Cache-Control", "private, no-cache");
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  app.get("/api/changes", (_req, res) => {
    setApiCacheHeaders(res);
    res.json(competitionChanges());
  });

  app.get("/api/updates/:slug", async (req, res) => {
    const { slug } = req.params;
    if (!updateScopes.includes(slug)) return res.sendStatus(404);
    setApiCacheHeaders(res);
    res.json(await fetchUpdates(Date.now(), slug));
  });

  app.get("/api/cups/:slug/:view", async (req, res) => {
    const { slug, view } = req.params;
    if (!Object.hasOwn(COMPETITIONS, slug)) return res.sendStatus(404);
    setApiCacheHeaders(res);
    if (view === "news") return res.json(cupHeadlines(await fetchNews(slug)));
    if (view === "matches") {
      const { events, readAt } = await fetchSeasonEvents(slug);
      return res.json(cupSchedule(events, readAt));
    }
    if (view !== "overview") return res.sendStatus(404);
    res.json(await (EURO_CUP_CONFIG[slug] ? fetchEuropeanCupData(slug) : fetchDomesticCupData(slug)));
  });

  // Dashboard: all leagues overview
  app.get("/api/dashboard", async (_req, res) => {
    try {
      setApiCacheHeaders(res);
      const leagues = withoutRepeats(await fetchAllLeagues());
      res.json({
        leagues,
        lastUpdated: leagues.map(l => l.tableReadAt).filter(Boolean).sort()[0],
      });
    } catch (error) {
      console.error("Dashboard fetch error:", error);
      res.status(500).json({ error: "Failed to fetch dashboard data" });
    }
  });

  // Single league detail
  app.get("/api/league/:slug", async (req, res) => {
    const slug = req.params.slug as LeagueSlug;
    if (!leagueSlugs.includes(slug)) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    try {
      setApiCacheHeaders(res);
      const data = await fetchLeagueData(slug);
      res.json(data);
    } catch (error) {
      console.error(`League fetch error for ${slug}:`, error);
      res.status(500).json({ error: "Failed to fetch league data" });
    }
  });

  // Saved daily chances and table positions for one league
  app.get("/api/history/:slug", async (req, res) => {
    const slug = req.params.slug as LeagueSlug;
    if (!leagueSlugs.includes(slug)) {
      res.status(404).json({ error: "League not found" });
      return;
    }
    if (!historyEnabled()) {
      res.status(503).json({ error: "History is not set up" });
      return;
    }
    try {
      setApiCacheHeaders(res);
      res.json(await fetchHistory(slug));
    } catch (error) {
      console.error(`History fetch error for ${slug}:`, error);
      res.status(500).json({ error: "Failed to fetch history" });
    }
  });

  // Written updates and when the next ones are due
  app.get("/api/updates", async (_req, res) => {
    try {
      setApiCacheHeaders(res);
      res.json(await fetchUpdates());
    } catch (error) {
      console.error("Updates fetch error:", error instanceof Error ? error.message : error);
      res.status(500).json({ error: "Failed to fetch updates" });
    }
  });

  // BBC news feed
  app.get("/api/news/bbc", async (_req, res) => {
    try {
      setApiCacheHeaders(res);
      const articles = await fetchBBCNews();
      res.json(articles);
    } catch (error) {
      console.error("BBC news fetch error:", error);
      res.status(500).json({ error: "Failed to fetch BBC news" });
    }
  });

  // League config
  app.get("/api/leagues", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
    res.json(LEAGUES);
  });

  // European Cups: all competitions
  app.get("/api/european-cups", async (_req, res) => {
    try {
      setApiCacheHeaders(res);
      const cups = await fetchAllEuropeanCups();
      res.json(cups);
    } catch (error) {
      console.error("European cups fetch error:", error);
      res.status(500).json({ error: "Failed to fetch European cups data" });
    }
  });

  // Single European cup detail
  app.get("/api/european-cup/:slug", async (req, res) => {
    const slug = req.params.slug;
    const fullSlug = slug.startsWith("uefa.") ? slug : `uefa.${slug}`;
    if (!EURO_CUP_CONFIG[fullSlug]) {
      res.status(404).json({ error: "Competition not found" });
      return;
    }
    try {
      setApiCacheHeaders(res);
      const data = await fetchEuropeanCupData(fullSlug);
      res.json(data);
    } catch (error) {
      console.error(`European cup fetch error for ${fullSlug}:`, error);
      res.status(500).json({ error: "Failed to fetch competition data" });
    }
  });

  // Domestic Cups: all domestic cup competitions
  app.get("/api/domestic-cups", async (_req, res) => {
    try {
      setApiCacheHeaders(res);
      const cups = await fetchAllDomesticCups();
      res.json(cups);
    } catch (error) {
      console.error("Domestic cups fetch error:", error);
      res.status(500).json({ error: "Failed to fetch domestic cups data" });
    }
  });

  return httpServer;
}

export async function warmCaches(): Promise<void> {
  const due = (slug: string) => needsFixtureCheck(slug);
  const european = Object.keys(EURO_CUP_CONFIG).filter(due);
  const domestic = Object.keys(DOMESTIC_CUP_CONFIG).filter(due);
  const leagues = await Promise.allSettled(leagueSlugs.filter(due).map(fetchLeagueData));
  await recordSnapshots(leagues.flatMap(l => l.status === "fulfilled" ? [l.value] : []));
  const cups = await Promise.allSettled([
    ...european.map(fetchEuropeanCupData),
    ...domestic.map(fetchDomesticCupData),
  ]);
  for (const result of [...leagues, ...cups]) {
    if (result.status === "rejected") console.error("[cache] refresh failed", result.reason);
  }
}
