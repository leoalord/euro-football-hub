import { formatDistanceToNow } from "date-fns";
import type { Article } from "@shared/schema";
import { linkSite, track } from "@/lib/analytics";
import { TabsList, TabsTrigger } from "./ui/tabs";

export function CompetitionTabsList({ name, live }: { name: string; live: boolean }) {
  return (
    <TabsList aria-label={`${name} news and matches`} className="league-tabs">
      <TabsTrigger value="overview">Overview</TabsTrigger>
      <TabsTrigger value="results">Results</TabsTrigger>
      <TabsTrigger value="fixtures">{live && <span className="live-dot" aria-label="Live matches" />}Fixtures</TabsTrigger>
      <TabsTrigger value="news">News</TabsTrigger>
    </TabsList>
  );
}

export function News({ articles, league, images = false }: { articles: Article[]; league: string; images?: boolean }) {
  return (
    <ul className="space-y-3">
      {articles.map(article => (
        <li key={article.id}>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex gap-3 group"
            onClick={() => track("news-click", { league, site: linkSite(article.url) })}
            data-testid={`news-${article.id}`}
          >
            {images && article.imageUrl && (
              <img src={article.imageUrl} alt="" className="w-20 h-14 object-cover rounded shrink-0" loading="lazy" />
            )}
            <div>
              <p className="text-sm leading-snug text-foreground group-hover:text-primary group-hover:underline">{article.headline}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {article.source}, {formatDistanceToNow(new Date(article.published), { addSuffix: true })}
              </p>
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
