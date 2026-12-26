import type { LeagueData } from "@shared/schema";
import { Fragment } from "react";

/** Explains a number in the table that results can't. The † also stands beside that number. */
export function TableNotes({ league }: { league: LeagueData }) {
  const chances = league.standings.some(t => t.titleChance || t.relegationChance);
  return (
    <div className="space-y-1">
      {chances && (
        <p className="text-xs text-muted-foreground">Chances come from Kalshi prices: {"<"} is an upper limit, * means low trading, so a rough figure. Blank means under 5%.</p>
      )}
      {league.insights?.notes?.map(note => (
        <p key={note.text} className="text-[13px] leading-snug text-muted-foreground max-w-[80ch]" data-testid="table-note">
          † {note.text}{" "}
          <a href={note.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">
            {new URL(note.url).hostname.replace(/^www\./, "")}
          </a>
          {note.byAi && " (written by AI)"}
        </p>
      ))}
    </div>
  );
}

export const hasFacts = ({ insights }: LeagueData) => !!(insights?.title || insights?.europe || insights?.relegation);

/** The state of each race in a line, with team names in bold. */
export function LeagueFacts({ league }: { league: LeagueData }) {
  const { title, europe, relegation } = league.insights ?? {};
  const facts = [["🏆", title], ["🌍", europe], ["🔻", relegation]].filter(([, text]) => text) as string[][];
  if (facts.length === 0) return null;
  // Longest first, so a short name can't match inside a longer one
  const names = league.standings.map(t => t.teamName).sort((a, b) => b.length - a.length)
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = names.length > 0 ? new RegExp(`(${names.join("|")})`) : undefined;
  return (
    <ul className="space-y-2 text-sm leading-snug">
      {facts.map(([icon, text]) => (
        <li key={text} className="flex gap-2.5 text-muted-foreground">
          <span aria-hidden="true">{icon}</span>
          <span>
            {(pattern ? text.split(pattern) : [text]).map((part, i) =>
              i % 2 ? <strong key={i} className="font-semibold text-foreground">{part}</strong> : <Fragment key={i}>{part}</Fragment>)}
          </span>
        </li>
      ))}
    </ul>
  );
}
