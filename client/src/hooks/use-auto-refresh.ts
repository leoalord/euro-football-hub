import { useEffect, useRef } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { scheduleFixtureChecks } from "@shared/fixture-refresh";
import {
  HEADLINES, type CompetitionChanges, type DashboardData, type DomesticCupData,
  type EuropeanCupData, type LeagueData, type SiteUpdates,
} from "@shared/schema";

type Competition = LeagueData | EuropeanCupData | DomesticCupData;

function fixtures(c: Competition) {
  if ("standings" in c) return [...c.nextMatches, ...c.upcomingMatches, ...c.recentMatches];
  if ("recentResults" in c) return [...c.upcomingMatches, ...c.recentResults];
  return [
    ...(c.leaguePhase?.upcomingMatches ?? []), ...(c.leaguePhase?.recentMatches ?? []),
    ...c.rounds.flatMap(round => round.ties.flatMap(tie => tie.matches)),
  ];
}

// Update a single entry without discarding the other cards or resetting their open tabs.
export async function refreshCompetition(client: QueryClient, c: Competition) {
  if ("standings" in c) {
    const fresh = await client.fetchQuery<LeagueData>({ queryKey: ["/api/league", c.slug], staleTime: 0 });
    client.setQueryData<DashboardData>(["/api/dashboard"], old => {
      if (!old) return old;
      const seen = new Set(old.leagues.filter(l => l.slug !== c.slug).flatMap(l => l.news.map(a => a.url)));
      const news = fresh.news.filter(a => !seen.has(a.url)).slice(0, HEADLINES);
      const leagues = old.leagues.map(l => l.slug === c.slug ? { ...fresh, news } : l);
      return { ...old, leagues, lastUpdated: leagues.map(l => l.tableReadAt).filter(Boolean).sort()[0] };
    });
  } else {
    const fresh = await client.fetchQuery<EuropeanCupData | DomesticCupData>({
      queryKey: ["/api/cups", c.slug, "overview"], staleTime: 0,
    });
    const key = "recentResults" in c ? "/api/domestic-cups" : "/api/european-cups";
    client.setQueryData<Competition[]>([key], old => old?.map(cup => cup.slug === c.slug ? fresh : cup));
    await client.invalidateQueries({ queryKey: ["/api/cups", c.slug, "matches"] });
  }
}

async function refreshUpdate(client: QueryClient, slug: string) {
  const data = await client.fetchQuery<SiteUpdates>({ queryKey: ["/api/updates", slug], staleTime: 0 });
  client.setQueryData<SiteUpdates>(["/api/updates"], old => {
    const next = { ...old?.next };
    delete next[slug];
    return { updates: { ...old?.updates, ...data.updates }, next: { ...next, ...data.next } };
  });
}

export function useCompetitionRefresh(competitions?: Competition[], selected?: string | null) {
  const client = useQueryClient();
  const { data, dataUpdatedAt } = useQuery<CompetitionChanges>({
    queryKey: ["/api/changes"], refetchInterval: 60_000, staleTime: 0, refetchOnWindowFocus: true,
  });
  const seen = useRef<CompetitionChanges>({});

  useEffect(() => {
    if (!data) return;
    for (const c of competitions ?? []) {
      if (selected && c.slug !== selected) continue;
      const signals = data[c.slug];
      if (!signals) continue;
      const change = "standings" in c
        ? { ...signals, fixtures: Math.max(signals.fixtures ?? 0, signals.news ?? 0) }
        : signals;
      const last = seen.current[c.slug] ??= {};
      const read = Date.parse(("standings" in c ? c.fixturesReadAt : c.lastUpdated) ?? "") || 0;
      const published = client.getQueryData<SiteUpdates>(["/api/updates"])?.updates?.[c.slug]?.publishedAt;
      const run = (key: keyof typeof change, after: number, task: () => Promise<void>) => {
        const stamp = change[key];
        if (!stamp || stamp <= Math.max(after, last[key] ?? 0)) return;
        last[key] = stamp;
        void task().catch(() => { if (last[key] === stamp) delete last[key]; });
      };
      run("fixtures", read, () => refreshCompetition(client, c));
      if (!("standings" in c)) {
        const queryKey = ["/api/cups", c.slug, "news"];
        run("news", client.getQueryState(queryKey)?.dataUpdatedAt ?? 0, () => client.invalidateQueries({ queryKey }));
      }
      run("update", Date.parse(published ?? "") || 0, () => refreshUpdate(client, c.slug));
    }
  }, [client, competitions, selected, data, dataUpdatedAt]);

  useEffect(() => {
    const stops = (competitions ?? []).filter(c => !selected || selected === c.slug).map(c =>
      scheduleFixtureChecks(fixtures(c), () => {
        void refreshCompetition(client, c).catch(() => { /* Retry on the next scheduled check. */ });
      }));
    return () => stops.forEach(stop => stop());
  }, [client, competitions, selected]);
}
