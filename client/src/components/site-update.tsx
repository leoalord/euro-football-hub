import { useCachedQuery } from "@/hooks/use-cached-query";
import { linkSite, track } from "@/lib/analytics";
import { EURO_CUP_CONFIG, LEAGUES, type LeagueSlug, type SiteUpdates, type UpdateKind } from "@shared/schema";
import { format, formatDistanceToNow } from "date-fns";

export function useSiteUpdates() {
  return useCachedQuery<SiteUpdates>({
    queryKey: ["/api/updates"],
    refetchInterval: 5 * 60_000,
    staleTime: 60_000,
  }).data;
}

const ICONS: Record<UpdateKind, string> = {
  title: "🏆", europe: "🌍", relegation: "🔻", surprise: "😮", goals: "⚽", red_card: "🟥", injury: "🚑", chances: "📈", news: "📰",
};

const SITE_NAMES: Record<string, string> = {
  "espn.com": "ESPN", "bbc.com": "BBC", "bbc.co.uk": "BBC", "skysports.com": "Sky Sports", "theguardian.com": "The Guardian",
  "reuters.com": "Reuters", "apnews.com": "AP", "uefa.com": "UEFA", "premierleague.com": "Premier League",
  "bundesliga.com": "Bundesliga", "legaseriea.it": "Serie A", "laliga.com": "LaLiga", "ligue1.com": "Ligue 1",
};

function siteName(url: string): string {
  const host = new URL(url).hostname;
  return SITE_NAMES[Object.keys(SITE_NAMES).find(d => host === d || host.endsWith(`.${d}`)) ?? ""] ?? host;
}

const scopeName = (scope: string) => LEAGUES[scope as LeagueSlug]?.name ?? EURO_CUP_CONFIG[scope]?.name ?? scope;

export function hasUpdate(data: SiteUpdates | undefined, scope: string): boolean {
  return !!(data?.updates?.[scope] || data?.next?.[scope]);
}

/** The latest written update for one competition, with its sources and when the next is due. */
export function UpdateBody({ data, scope }: { data?: SiteUpdates; scope: string }) {
  const update = data?.updates?.[scope];
  const next = data?.next?.[scope];
  const due = next && `Next update around ${format(new Date(next), "EEE MMM d, h:mm a")}.`;
  if (!update) return due ? <p className="text-[13px] text-muted-foreground">{due}</p> : null;
  return (
    <div data-testid={`update-${scope}`}>
      <p className="text-base font-semibold leading-snug text-foreground mb-2.5">{update.headline}</p>
      <ul className="space-y-2.5 text-sm leading-snug">
        {update.items.map(item => (
          <li key={item.text} className="flex gap-2.5">
            <span aria-hidden="true">{ICONS[item.kind ?? "news"]}</span>
            <span className="text-muted-foreground">
              {item.lead && <strong className="block font-semibold text-foreground">{item.lead}</strong>}
              {item.text}
              {item.sourceUrl && (
                <>
                  {" "}
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => track("update-source-click", { competition: scopeName(scope), site: linkSite(item.sourceUrl!) })}
                    className="text-primary underline underline-offset-2 whitespace-nowrap"
                  >
                    {siteName(item.sourceUrl)}
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Written by AI {formatDistanceToNow(new Date(update.publishedAt), { addSuffix: true })} from {update.games} {update.games === 1 ? "result" : "results"}. {due}
      </p>
    </div>
  );
}
