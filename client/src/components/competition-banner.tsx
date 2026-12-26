import { ArrowRight, ChevronRight, Trophy } from "lucide-react";
import { Link } from "wouter";
import type { LeagueData, DomesticCupData, EuropeanCupData } from "@shared/schema";

type Competition = LeagueData | DomesticCupData | EuropeanCupData;

// Wide graphics are cropped at the edges on small screens. Keep the focal point near the middle.
function Ribbon({ slug }: { slug: string }) {
  const art = () => {
    switch (slug) {
      case "eng.1":
        return <>
          <path d="M0 118 295 -14H405L242 68 440 0 208 124Z" opacity=".24" />
          <path d="M240 130 486 -10H638L481 61 653 10 400 130Z" fill="#ff2882" />
          <path d="M394 134 616 -4H734L596 50 720 14 490 133Z" />
          <path d="M301 125 526 -9M503 132 751 -5" stroke="white" strokeWidth="2" />
        </>;
      case "ger.1":
        return Array.from({ length: 7 }, (_, i) =>
          <path key={i} transform={`translate(${i * 84})`} opacity={.15 + .12 * i} d="M54 -5h65l83 65-83 65H54l83-65Z" />);
      case "ita.1":
        return <>
          <path d="M50 120 250 0H420L210 120ZM410 120 610 0H790L580 120Z" opacity=".3" />
          <path d="M180 -20H355L572 132H426Z" opacity=".65" />
          <path d="M345 -10H510L690 130H540Z" />
          <path d="M544 0 728 135M562 0 746 135M580 0 764 135" stroke="white" strokeWidth="5" />
        </>;
      case "uefa.champions":
        return <>
          <path d="m120 14 176 30 74-97-7 117 162 57-177-24-103 66 50-88Z" opacity=".35" />
          <path d="m430 138 132-106-49-79 101 48 164-28-120 72 22 100-93-68Z" />
        </>;
      case "fra.1":
        return Array.from({ length: 8 }, (_, i) =>
          <rect key={i} x={150+i*38} y="-55" width="266" height="215" rx="60" transform="skewX(-34)" fill="none" stroke="currentColor" strokeWidth={i === 6 ? 30 : 5} opacity={.18+.11*i} />);
      case "uefa.europa":
        return Array.from({ length: 6 }, (_, i) =>
          <path key={i} transform={`translate(${i * 118})`} opacity={.26 + .14 * i} d="M0 0h100l84 120H84l49-12Z" />);
      case "uefa.europa.conf":
        return Array.from({ length: 11 }, (_, i) =>
          <path key={i} transform={`translate(${i * 68})`} d="M80 0 0 120h22L90 0Z" opacity={.14 + i * .08} />);
      case "eng.fa":
        return <path d="M410 0v120m-216-60h516" stroke="currentColor" opacity=".55" strokeWidth="54" transform="skewX(-22)" />;
      case "eng.league_cup":
        return <path d="M190 0q360 180 610 0M190 120q360-180 610 0" fill="none" stroke="currentColor" strokeWidth="24" />;
      case "ger.dfb_pokal":
        return Array.from({ length: 7 }, (_, i) =>
          <path key={i} transform={`translate(${i * 102})`} opacity={.25 + .1 * i} d="M0 0h80l30 60-30 60H0l70-60Z" />);
      case "ita.coppa_italia":
        return ["#1ce49a", "#fff", "#ff465a"].map((color, i) =>
          <path key={color} transform={`translate(${i * 80})`} fill={color} d="M185 120 445 0h80L265 120Z" />);
      case "esp.copa_del_rey":
        return <path d="M190 0l150 72L460-8l120 80L730 0l-60 120H250Z" />;
      case "fra.coupe_de_france":
        return <path d="M130 0Q480 220 850-20M110 32Q510 248 840 20" fill="none" stroke="currentColor" strokeWidth="20" />;
      default:
        return Array.from({ length: 9 }, (_, i) =>
          <ellipse key={i} cx="486" cy="142" rx={60+i*35} ry={55+i*17} transform="rotate(-22 486 142)" fill="none" stroke="currentColor" strokeWidth={i === 3 ? 26 : 5} opacity={1-i*.1} />);
    }
  };
  return <svg viewBox="0 0 800 120" preserveAspectRatio="none" className="ribbon" aria-hidden="true" fill="currentColor">{art()}</svg>;
}

export function CompetitionBanner({ competition, detail = false }: { competition: Competition; detail?: boolean }) {
  const { name, slug, logo } = competition;
  const league = "standings" in competition;
  const Heading = detail ? "h1" : "h2";
  const compact = !detail && !league;
  return (
    <div className={`competition-banner ${compact ? "compact" : ""}`}>
      <Ribbon slug={slug} />
      {logo && !compact && <img src={logo} alt="" className="watermark" />}
      {logo ? <img src={logo} className="competition-logo" alt="" /> : <Trophy className="competition-logo" />}
      <div className="min-w-0">
        {league && <p className="country"><span aria-hidden="true">{competition.flag}</span> {competition.country}</p>}
        <Heading className="font-display outline-none" id={`${slug}-name`} tabIndex={-1}>{name}</Heading>
        {!league && <p className="round">{competition.seasonLabel && `${competition.seasonLabel} · `}{competition.currentRound} {"countryFlag" in competition && competition.countryFlag}</p>}
      </div>
      {!detail && (league ? (
        <Link href={`/league/${slug}`} className="league-link" aria-label={`Full ${name} page`}>
          <span className="hidden sm:block">Full league</span><ArrowRight size={17} />
        </Link>
      ) : <ChevronRight className="ml-auto shrink-0" size={20} />)}
    </div>
  );
}
