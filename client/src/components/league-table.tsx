import { TeamCrest } from "@/components/team-crest";
import { breakable } from "@/lib/utils";
import { worthShowing } from "@shared/chances";
import { COMPETITIONS, type Chance, type ChanceMove, type LeagueData, type StandingEntry, type TableChanges } from "@shared/schema";
import { format, formatDistanceToNow } from "date-fns";

const cupSlugs = Object.fromEntries(Object.entries(COMPETITIONS).map(([slug, cup]) => [cup.shortName, slug]));

export function CupBadge({ code, title }: { code: string; title?: string }) {
  return <span className="competition-badge" data-competition={cupSlugs[code]} title={title}>{code}</span>;
}

function zoneClass(zone?: string): string {
  const z = (zone || "").toLowerCase();
  if (z.includes("champions")) return "zone-ucl";
  if (z.includes("europa")) return "zone-europa";
  if (z.includes("conference")) return "zone-conference";
  if (z.includes("relegation")) return "zone-relegation";
  return "zone-none";
}

const RESULT = {
  W: { letter: "W", name: "Win" },
  D: { letter: "D", name: "Draw" },
  L: { letter: "L", name: "Loss" },
} as const;

/** Last five results. The data is newest first; shown oldest to newest. */
export function FormIndicator({ form }: { form?: string }) {
  if (!form) return null;
  const results = form.slice(0, 5).split("").reverse().map(c => RESULT[c as keyof typeof RESULT]);
  return (
    <div
      className="form-strip"
      role="img"
      aria-label={`Form, oldest first: ${results.map(r => r?.name ?? "Unknown").join(", ")}`}
    >
      {results.map((r, i) => (
        <span key={i} data-result={r?.letter} title={r?.name}>{r?.letter ?? "–"}</span>
      ))}
    </div>
  );
}

export function CompetitionBadges({ competitions }: { competitions?: StandingEntry["activeCompetitions"] }) {
  if (!competitions?.length) return null;
  return (
    <span className="inline-flex gap-0.5">
      {competitions.map(c => (
        <CupBadge key={c.slug} code={c.shortName} title={`Still in the ${c.name}${c.stage ? `: ${c.stage}` : ""}`} />
      ))}
    </span>
  );
}

/** "2026-12-19" as a date in the reader's calendar, not shifted by their time zone. */
const savedDate = (day: string) => format(new Date(`${day}T00:00:00`), "EEE MMM d");

/**
 * Places get an arrow and chances a plus or minus, so the two can't be confused. Color says
 * whether the move is good for the team.
 */
function MoveMark({ up, good, amount, label, places = false }: { up: boolean; good: boolean; amount?: number; label: string; places?: boolean }) {
  const sign = places ? <span className="text-[9px] align-[1px]">{up ? "▲" : "▼"}</span> : amount ? (up ? "+" : "−") : up ? "↑" : "↓";
  return (
    <span className={`text-xs font-medium whitespace-nowrap ${good ? "text-emerald-700 dark:text-emerald-400" : "text-orange-800 dark:text-orange-400"}`} title={label}>
      <span aria-hidden="true">{sign}{amount}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Names the day the marks in the table compare with. Nothing without saved history. */
export function ChangesNote({ changes }: { changes?: TableChanges }) {
  if (!changes) return null;
  const unsized = Object.values(changes.teams).some(t => [t.title, t.relegation].some(m => m && !m.points));
  const date = <time dateTime={changes.since} className="font-medium text-foreground">{savedDate(changes.since)}</time>;
  return (
    <p className="mb-2 text-[13px] text-muted-foreground" data-testid="changes-note">
      {Object.keys(changes.teams).length > 0
        ? <>Since {date}: <span className="whitespace-nowrap">▲▼ places,</span> <span className="whitespace-nowrap">+/− percentage points{unsized && ", ↑↓ size unknown"}</span></>
        : <>No place changes or big chance moves recorded since {date}</>}
    </p>
  );
}

/** Jumps to the note, which on a phone is a long way below. Not a link: the address bar holds the page. */
const NoteSign = () => (
  <button
    type="button"
    className="font-normal px-1 -mr-1 hover:text-foreground"
    aria-label="See the note under the table"
    onClick={e => e.currentTarget.closest("section, main")?.querySelector("[data-testid=table-note]")?.scrollIntoView({ block: "center" })}
  >
    †
  </button>
);

function ChanceCell({ chance, column, kind, confirmed, move, since, noted = false }: {
  chance?: Chance;
  /** The same chance for every team, to tell who is in the running. */
  column: (Chance | undefined)[];
  kind: "title" | "relegation";
  confirmed?: StandingEntry["confirmed"];
  move?: ChanceMove;
  since?: string;
  noted?: boolean;
}) {
  const cell = "text-right py-0.5 px-1 xl:px-2 tabular-nums whitespace-nowrap";
  if (confirmed) {
    const isThis = (confirmed === "champions") === (kind === "title");
    return (
      <td className={`${cell} text-xs font-semibold ${kind === "title" ? "text-amber-800 dark:text-yellow-300" : "text-rose-700 dark:text-red-300"}`}>
        {isThis ? (confirmed === "champions" ? "Champions" : "Relegated") : ""}
      </td>
    );
  }
  if (!chance) {
    return (
      <td className={`${cell} text-muted-foreground`} title="No reliable number available">
        <span aria-label="No reliable number">–</span>
      </td>
    );
  }
  // A chance that has just moved is news, even when it moved out of the running
  if (!move && !worthShowing(chance, column)) {
    return <td className={cell} title="Under 5%"><span className="sr-only">Under 5%</span>{noted && <NoteSign />}</td>;
  }
  const strong = !chance.upperBound && chance.pct >= 5;
  const color = strong ? (kind === "title" ? "text-amber-800 dark:text-yellow-300 font-semibold" : "text-rose-700 dark:text-red-300 font-semibold") : "text-muted-foreground";
  const note = [
    chance.upperBound && "Nobody is offering to buy at any price, so this is only an upper limit",
    chance.thin && "Rough figure: few trades or a wide gap between buyers and sellers",
  ].filter(Boolean).join(". ") || undefined;
  return (
    <td className={`${cell} ${color}`} title={note}>
      {/* The move sits beside the figure, or under it on phones, where there is no room */}
      <span className="inline-flex flex-col items-end sm:flex-row-reverse sm:items-baseline sm:gap-1.5">
        <span><ChanceLabel chance={chance} />{noted && <NoteSign />}</span>
        {move && since && <span className="leading-none sm:leading-[inherit]"><ChanceMark move={move} kind={kind} since={since} /></span>}
      </span>
    </td>
  );
}

/** The figure, with an asterisk when few trades stand behind it. */
export function ChanceLabel({ chance }: { chance: Chance }) {
  return <>{chance.label}{chance.thin && <span role="img" aria-label=", low trading">*</span>}</>;
}

function ChanceMark({ move, kind, since }: { move: ChanceMove; kind: "title" | "relegation"; since: string }) {
  const amount = move.points ? ` ${move.points} percentage points` : "";
  return (
    <MoveMark
      up={move.up}
      good={move.up === (kind === "title")}
      amount={move.points}
      label={`${move.up ? "Up" : "Down"}${amount}, from ${move.was} on ${savedDate(since)}`}
    />
  );
}

/** Every team in the league, with both chances on each row and what moved since the saved day. */
export function LeagueTable({ standings, changes, notes = [], detailed = false }: { standings: StandingEntry[]; changes?: TableChanges; notes?: { teamName: string; column: "points" | "relegation" }[]; detailed?: boolean }) {
  if (standings.length === 0) {
    return <p className="px-4 py-6 text-center text-base text-muted-foreground">The table is unavailable right now.</p>;
  }
  const titles = standings.map(t => t.titleChance);
  const relegations = standings.map(t => t.relegationChance);
  const anyMoved = !!changes && standings.some(t => changes.teams[t.teamId]?.wasRank);
  const extra = "hidden md:table-cell text-center py-0.5 px-1 xl:px-2 tabular-nums text-muted-foreground";
  const head = "font-medium py-1 px-1 xl:px-2";
  return (
    <table className="standings w-full text-[13px] sm:text-sm leading-[21px] sm:leading-[21px]" data-testid="standings-table">
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th className={`${head} text-right w-8`}><abbr title="Position" className="no-underline">#</abbr></th>
          {anyMoved && <th className="hidden sm:table-cell w-7 min-w-7 p-0"><span className="sr-only">Places moved</span></th>}
          <th className={`${head} text-left pl-2`}>Team</th>
          <th className={`${head} text-center`}><abbr title="Games played" className="no-underline">GP</abbr></th>
          {detailed && ["W", "D", "L", "GF", "GA"].map(h => <th key={h} className={`${head} hidden md:table-cell`}>{h}</th>)}
          <th className={`${head} text-right hidden sm:table-cell`}><abbr title="Goal difference" className="no-underline">GD</abbr></th>
          <th className={`${head} text-right`}>Pts</th>
          <th className={`${head} text-center hidden sm:table-cell whitespace-nowrap`} title="Newest match on the right">Last 5</th>
          <th className={`${head} text-right`}>Title</th>
          <th className={`${head} text-right pr-3`}>Relegated</th>
        </tr>
      </thead>
      <tbody>
        {standings.map(team => {
          const change = changes?.teams[team.teamId];
          const noted = (column: "points" | "relegation") => notes.some(n => n.teamName === team.teamName && n.column === column);
          const places = change?.wasRank ? change.wasRank - team.rank : 0;
          const placeMark = places !== 0 && (
            <MoveMark
              up={places > 0}
              good={places > 0}
              amount={Math.abs(places)}
              places
              label={`${places > 0 ? "Up" : "Down"} ${Math.abs(places)} ${Math.abs(places) === 1 ? "place" : "places"} since ${savedDate(changes!.since)}`}
            />
          );
          return (
          <tr
            key={team.teamId}
            className="border-b border-border/70 last:border-0"
            data-testid={`standing-row-${team.teamId}`}
          >
            <td className={`text-right py-0.5 px-1 xl:px-2 tabular-nums text-muted-foreground ${zoneClass(team.zone)}`} title={team.zone}>
              {team.rank}
              {placeMark && <span className="block sm:hidden leading-none pb-0.5">{placeMark}</span>}
            </td>
            {anyMoved && <td className="hidden sm:table-cell py-0.5 pl-0.5 pr-0 w-7 min-w-7 text-left">{placeMark}</td>}
            <td className="py-0.5 px-1 xl:px-2 pl-2 w-full max-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <TeamCrest src={team.teamLogo} className="w-[18px] h-[18px] object-contain flex-shrink-0" />
                {/* On phones names wrap and badges sit underneath, so neither gets cut off. */}
                <div className="min-w-0 sm:flex sm:items-center sm:gap-2">
                  <span className="block font-semibold leading-snug text-foreground [overflow-wrap:anywhere] sm:truncate" title={team.teamName}>{breakable(team.teamName)}</span>
                  <span className={detailed ? "flex-shrink-0" : "flex-shrink-0 hidden sm:inline lg:hidden xl:inline"}>
                    <CompetitionBadges competitions={team.activeCompetitions} />
                  </span>
                </div>
              </div>
              {detailed && (
                <div className="md:hidden mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums">
                  <span>W {team.wins}</span><span>D {team.draws}</span><span>L {team.losses}</span>
                  <span>GF {team.goalsFor}</span><span>GA {team.goalsAgainst}</span>
                  <span className="sm:hidden">GD {team.goalDifference}</span>
                  <div className="sm:hidden"><FormIndicator form={team.recentForm} /></div>
                </div>
              )}
            </td>
            <td className="text-center py-0.5 px-1 xl:px-2 tabular-nums text-muted-foreground">{team.gamesPlayed}</td>
            {detailed && [team.wins, team.draws, team.losses, team.goalsFor, team.goalsAgainst].map((n, i) => (
              <td key={i} className={extra}>{n}</td>
            ))}
            <td className="text-right py-0.5 px-1 xl:px-2 tabular-nums text-muted-foreground hidden sm:table-cell">
              {team.goalDifference > 0 ? `+${team.goalDifference}` : team.goalDifference}
            </td>
            <td className="text-right py-0.5 px-1 xl:px-2 tabular-nums font-bold text-foreground whitespace-nowrap points">{team.points}{noted("points") && <NoteSign />}</td>
            <td className={`text-center py-0.5 px-1 xl:px-2 hidden sm:table-cell`}>
              <FormIndicator form={team.recentForm} />
            </td>
            <ChanceCell chance={team.titleChance} column={titles} kind="title" confirmed={team.confirmed} move={change?.title} since={changes?.since} />
            <ChanceCell chance={team.relegationChance} column={relegations} kind="relegation" confirmed={team.confirmed} move={change?.relegation} since={changes?.since} noted={noted("relegation")} />
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ago(iso?: string): string {
  return iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "unavailable";
}

/** When each source was actually read. */
export function ReadTimes({ league }: { league: LeagueData }) {
  return <p className="text-xs text-muted-foreground">Table read {ago(league.tableReadAt)}. {league.fixturesReadAt && `Matches checked ${ago(league.fixturesReadAt)}. `}Chances read {ago(league.oddsReadAt)}.</p>;
}

const ZONES = [
  ["--zone-ucl", "Champions League"],
  ["--zone-europa", "Europa League"],
  ["--zone-conference", "Conference League"],
  ["--zone-relegation", "Relegation zone or play-off"],
] as const;

export function TableKey({ league }: { league?: LeagueData }) {
  const hasPlayoff = !league || league.standings.some(t => t.zone === "Relegation play-off");
  return (
    <div className="space-y-2 text-sm text-muted-foreground max-w-[80ch] leading-relaxed">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {ZONES.map(([color, label]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="w-1 h-3" style={{ background: `hsl(var(${color}))` }} />
            {label}
          </span>
        ))}
        <span>Form shows the last five league games, newest on the right.</span>
        <span>Colors show where teams would finish if the season ended today.</span>
      </div>
      <p>
        Title and Relegated are chances taken from prices on Kalshi, a prediction market. It is one source, not an
        average yet. Prices include a small margin, so a column can add up to more than it should. An asterisk (*) marks a rough
        figure: fewer than 1,000 contracts traded, or a wide gap between buyers and sellers. A {"<"} marks an upper limit: nobody is offering to buy, so the real chance may be much lower. A dash means there is no price reliable enough to show. A blank means under 5%. Smaller chances show only for the few teams closest to it, or after a recent move.
        {" "}Moves in a chance are shown from 3 percentage points, or 10 when today's figure is rough. The earlier figure may have been rough too.
        {hasPlayoff && " In Germany and France, 16th place goes to a relegation play-off."}
      </p>
    </div>
  );
}
