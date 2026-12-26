import type { LeagueData } from "@shared/schema";
import { Fragment } from "react";

/** The state of each race in a line, with team names in bold. */
export function LeagueFacts({ league }: { league: LeagueData }) {
  const { title, europe, relegation, notes = [] } = league.insights ?? {};
  const facts = [["🏆", title], ["🌍", europe], ["🔻", relegation], ...notes.map(n => ["⚖️", n])].filter(([, text]) => text) as string[][];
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
