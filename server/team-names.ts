/**
 * One fixed list for matching team names across sources. Matching is exact
 * after cleaning up spelling: an unlisted team shows no number, which is better
 * than showing another team's number (e.g. "Paris" for Paris Saint-Germain).
 */

/** Lowercase and strip accents/odd apostrophes so "Málaga" matches "Malaga". */
export function normalizeTeamName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u00b4'`]/g, "")
    .toLowerCase()
    .trim();
}

// Club-type words that carry no identity and that sources add or drop freely.
const GENERIC = new Set(["fc", "cf", "afc", "ac", "as", "sc", "aj", "fk", "sk"]);

function clean(name: string): string {
  const words = normalizeTeamName(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = words.filter(w => !GENERIC.has(w));
  return (kept.length > 0 ? kept : words).join(" ");
}

// Another source's (or ESPN's alternative) spelling -> ESPN's usual spelling.
const ALIASES: Record<string, string> = {
  // England
  "Bradford": "Bradford City",
  "Brighton": "Brighton & Hove Albion",
  "Coventry": "Coventry City",
  "Newcastle": "Newcastle United",
  "Nottingham": "Nottingham Forest",
  "Tottenham": "Tottenham Hotspur",
  "West Ham": "West Ham United",
  "Wolverhampton": "Wolverhampton Wanderers",
  "Wolves": "Wolverhampton Wanderers",
  // Germany
  "Bremen": "Werder Bremen",
  "Dortmund": "Borussia Dortmund",
  "Elversberg": "SV Elversberg",
  "Frankfurt": "Eintracht Frankfurt",
  "Hamburg": "Hamburg SV",
  "Heidenheim": "1. FC Heidenheim 1846",
  "1. FC Heidenheim": "1. FC Heidenheim 1846",
  "Hoffenheim": "TSG Hoffenheim",
  "Leipzig": "RB Leipzig",
  "Leverkusen": "Bayer Leverkusen",
  "M´gladbach": "Borussia Mönchengladbach",
  "Paderborn": "SC Paderborn 07",
  "Schalke": "Schalke 04",
  "Stuttgart": "VfB Stuttgart",
  "Union Berlin": "1. FC Union Berlin",
  "Wolfsburg": "VfL Wolfsburg",
  // Italy
  "Inter": "Internazionale",
  "Parma Calcio": "Parma",
  // Spain
  "Athletic Bilbao": "Athletic Club",
  "Atletico": "Atlético Madrid",
  "Betis": "Real Betis",
  "Deportivo De La Coruna": "Deportivo",
  "Oviedo": "Real Oviedo",
  // France
  "Paris": "Paris FC",
  "PSG": "Paris Saint-Germain",
  "Stade Brest 29": "Brest",
  "Stade Rennes": "Stade Rennais",
  "Strasbourg Alsace": "Strasbourg",
  // Rest of Europe
  "Aarhus": "AGF",
  "Ajax": "Ajax Amsterdam",
  "Alkmaar": "AZ Alkmaar",
  "Banja Luka": "Borac Banja Luka",
  "Be`er Sheva": "Hapoel Be'er",
  "Bodoe/Glimt": "Bodo/Glimt",
  "Copenhagen": "F.C. København",
  "Crvena Zvezda": "Red Star Belgrade",
  "Egnatia Rrogozhine": "Egnatia",
  "Enschede": "FC Twente",
  "Ferencvarosi": "Ferencvaros",
  "Feyenoord": "Feyenoord Rotterdam",
  "Gent": "KAA Gent",
  "Hajduk": "Hajduk Split",
  "IC Escaldes": "Inter D'Escaldes",
  "Iberia": "Iberia 1999",
  "Jagiellonia": "Jagiellonia Bialystok",
  "Kairat": "Kairat Almaty",
  "Kauno": "Kauno Zalgiris",
  "Kuopion Palloseura": "KuPS Kuopio",
  "LASK": "LASK Linz",
  "Lillestroem": "Lillestrom",
  "Mjallby": "Mjällby AIF",
  "Nijmegen": "NEC Nijmegen",
  "Nordsjaelland": "FC Nordsjælland",
  "Plzen": "Viktoria Plzen",
  "SL Benfica": "Benfica",
  "Sabah Masazir": "Sabah FK",
  "Salzburg": "RB Salzburg",
  "Shakhtar": "Shakhtar Donetsk",
  "St. Truidense": "Sint-Truidense",
  "Uni Craiova": "Universitatea Craiova",
  "CSU Craiova": "Universitatea Craiova",
  "Union Gilloise": "Union St.-Gilloise",
};

const ALIAS_KEYS = new Map(Object.entries(ALIASES).map(([from, to]) => [clean(from), clean(to)]));

export function teamKey(name: string): string {
  const key = clean(name);
  return ALIAS_KEYS.get(key) ?? key;
}

export function sameTeam(a: string, b: string): boolean {
  const key = teamKey(a);
  return key !== "" && key === teamKey(b);
}

/** ESPN's logo for dark backgrounds. A few teams don't have one, so the page falls back to the normal logo. */
export function darkLogo(url?: string): string {
  return (url ?? "").replace("/teamlogos/soccer/500/", "/teamlogos/soccer/500-dark/");
}
