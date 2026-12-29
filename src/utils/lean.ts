// Voting "lean": how far a voter's ballots deviate from the panel average
// for a given team or player.
//
// Every pick is turned into points (1st = most). For each award-year the panel
// average points per player is computed over ALL ballots (omissions count as 0).
// A voter's deviation for a target is Σ(their points − panel average) over the
// ballots where the target received any votes from the panel.

export interface RawPick {
  place?: string;
  allNbaTeam?: string;
  player: string;
  playerTeam: string;
}
export interface RawBallot { year: string; award: string; picks: RawPick[] }
export interface RawVoter { affiliations: string[]; votes: RawBallot[] }
export type RawVoters = Record<string, RawVoter>;

// Award-years whose voter data is flagged as incomplete/incorrect on the site.
const EXCLUDED = new Set(["2023|All-NBA", "2023|All-Defensive"]);

export const TEAM_NAMES: Record<string, string> = {
  ATL: "Atlanta Hawks", BKN: "Brooklyn Nets", BOS: "Boston Celtics", CHA: "Charlotte Hornets",
  CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GSW: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "Los Angeles Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat",
  MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves", NOP: "New Orleans Pelicans", NYK: "New York Knicks",
  OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
  POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SAS: "San Antonio Spurs", TOR: "Toronto Raptors",
  UTA: "Utah Jazz", WAS: "Washington Wizards",
};

const TEAM_ALIASES: Record<string, string> = {
  GS: "GSW", SA: "SAS", "Okahoma City": "OKC", "interim with GS": "GSW",
};

export function normalizeTeam(raw: string): string {
  const t = raw.replace(/\*/g, "").trim();
  return TEAM_ALIASES[t] ?? t;
}

function pointsFor(award: string, slot: string): number {
  const rank = parseInt(slot, 10);
  if (award === "All-NBA") return ({ 1: 5, 2: 3, 3: 1 } as Record<number, number>)[rank] ?? 0;
  if (award === "All-Defensive" || award === "All-Rookie") return ({ 1: 2, 2: 1 } as Record<number, number>)[rank] ?? 0;
  const slots = award === "MVP" ? 5 : 3;
  return rank >= 1 && rank <= slots ? slots - rank + 1 : 0;
}

export function slotLabel(award: string, slot: string): string {
  return ["All-NBA", "All-Defensive", "All-Rookie"].includes(award) ? `${slot} team` : slot;
}

interface Entry { player: string; team: string; slot: string; pts: number }
interface Ballot { voter: string; year: string; award: string; entries: Entry[] }

export interface LeanData {
  voters: string[];
  affiliation: Record<string, string>;
  years: string[];
  awards: string[];
  teams: string[];
  players: string[];
  ballots: Ballot[];
  // `${year}|${award}` -> panel average points keyed by `${player}|${team}`
  panel: Record<string, Map<string, number>>;
}

export function buildLeanData(raw: RawVoters): LeanData {
  const ballots: Ballot[] = [];
  const affiliation: Record<string, string> = {};
  const years = new Set<string>(), awards = new Set<string>(), teams = new Set<string>(), players = new Set<string>();
  const totals: Record<string, Map<string, number>> = {};
  const counts: Record<string, number> = {};

  for (const [voter, v] of Object.entries(raw)) {
    affiliation[voter] = v.affiliations[v.affiliations.length - 1] ?? "";
    for (const b of v.votes) {
      const key = `${b.year}|${b.award}`;
      if (EXCLUDED.has(key)) continue;
      const entries: Entry[] = [];
      for (const p of b.picks) {
        const team = normalizeTeam(p.playerTeam);
        const slot = p.place ?? p.allNbaTeam ?? "";
        if (!team || !(team in TEAM_NAMES)) continue; // unparseable rows (some 2015 ballots)
        entries.push({ player: p.player, team, slot, pts: pointsFor(b.award, slot) });
      }
      ballots.push({ voter, year: b.year, award: b.award, entries });
      counts[key] = (counts[key] ?? 0) + 1;
      const tot = (totals[key] ??= new Map());
      for (const e of entries) {
        const k = `${e.player}|${e.team}`;
        tot.set(k, (tot.get(k) ?? 0) + e.pts);
        years.add(b.year); awards.add(b.award); teams.add(e.team); players.add(e.player);
      }
    }
  }

  const panel: LeanData["panel"] = {};
  for (const [key, tot] of Object.entries(totals)) {
    const m = new Map<string, number>();
    for (const [k, sum] of tot) m.set(k, sum / counts[key]);
    panel[key] = m;
  }

  return {
    voters: Object.keys(raw).sort(),
    affiliation,
    years: [...years].sort(),
    awards: [...awards],
    teams: [...teams].sort(),
    players: [...players].sort(),
    ballots,
    panel,
  };
}

export type Target = { kind: "team"; team: string } | { kind: "player"; player: string };

export interface BallotDelta {
  year: string;
  award: string;
  picks: { player: string; slot: string }[];
  actual: number;   // voter's points for the target on this ballot
  expected: number; // panel-average points for the target
  delta: number;
}

export interface VoterLean {
  voter: string;
  affiliation: string;
  ballots: number;     // ballots in which the panel gave the target any votes
  totalBallots: number; // all ballots the voter cast within the filter
  net: number;         // Σ delta
  avg: number;         // net / ballots
  z: number | null;    // avg vs. other qualifying voters (σ)
  deltas: BallotDelta[];
}

export interface LeanFilter {
  target: Target;
  yearFrom: string;
  yearTo: string;
  awards: string[];
  minBallots: number;
}

export interface LeanResult {
  rows: VoterLean[];
  median: number;
  stdev: number;
}

export function computeLean(data: LeanData, f: LeanFilter): LeanResult {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const wantPlayer = f.target.kind === "player" ? norm(f.target.player) : "";
  const matches = (e: { player: string; team: string }) =>
    f.target.kind === "team" ? e.team === f.target.team : norm(e.player) === wantPlayer;

  // Expected points for the target per award-year (voter-independent).
  const expectedCache = new Map<string, number>();
  const expectedFor = (key: string) => {
    let v = expectedCache.get(key);
    if (v === undefined) {
      v = 0;
      for (const [k, mean] of data.panel[key] ?? []) {
        const i = k.lastIndexOf("|");
        if (matches({ player: k.slice(0, i), team: k.slice(i + 1) })) v += mean;
      }
      expectedCache.set(key, v);
    }
    return v;
  };

  const byVoter = new Map<string, VoterLean>();
  const totals = new Map<string, number>();
  for (const b of data.ballots) {
    if (b.year < f.yearFrom || b.year > f.yearTo || !f.awards.includes(b.award)) continue;
    totals.set(b.voter, (totals.get(b.voter) ?? 0) + 1);
    const expected = expectedFor(`${b.year}|${b.award}`);
    if (expected <= 0) continue;
    const mine = b.entries.filter(matches);
    const actual = mine.reduce((s, e) => s + e.pts, 0);
    let row = byVoter.get(b.voter);
    if (!row) {
      row = { voter: b.voter, affiliation: data.affiliation[b.voter], ballots: 0, totalBallots: 0, net: 0, avg: 0, z: null, deltas: [] };
      byVoter.set(b.voter, row);
    }
    row.ballots++;
    row.net += actual - expected;
    row.deltas.push({
      year: b.year, award: b.award,
      picks: mine.map(e => ({ player: e.player, slot: e.slot })),
      actual, expected, delta: actual - expected,
    });
  }

  const rows = [...byVoter.values()].filter(r => r.ballots >= f.minBallots);
  for (const r of rows) {
    r.totalBallots = totals.get(r.voter) ?? r.ballots;
    r.avg = r.net / r.ballots;
    r.deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }
  const avgs = rows.map(r => r.avg).sort((a, b) => a - b);
  const mean = avgs.reduce((s, x) => s + x, 0) / (avgs.length || 1);
  const stdev = Math.sqrt(avgs.reduce((s, x) => s + (x - mean) ** 2, 0) / (avgs.length || 1));
  const median = avgs.length ? avgs[Math.floor(avgs.length / 2)] : 0;
  for (const r of rows) r.z = stdev > 0 ? (r.avg - mean) / stdev : null;
  return { rows, median, stdev };
}

// ---- One voter's lean across all teams (or all players) ----------------------

export interface TargetLean {
  key: string;        // team code, or accent-stripped lowercase player name
  label: string;      // team code, or player display name
  ballots: number;    // ballots in which the panel gave this team/player any votes
  net: number;        // Σ (voter points − panel average)
  deltas: BallotDelta[];
}

export interface VoterLeanResult {
  totalBallots: number; // all ballots this voter cast within the filter
  rows: TargetLean[];
}

export interface VoterLeanFilter {
  yearFrom: string;
  yearTo: string;
  awards: string[];
  minBallots: number;
  group: "team" | "player";
}

const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Same math as computeLean, run for every team (or player) for a single voter.
export function computeVoterLean(data: LeanData, voter: string, f: VoterLeanFilter): VoterLeanResult {
  const groupOf = (player: string, team: string) => (f.group === "team" ? team : normName(player));
  const rows = new Map<string, TargetLean>();
  let totalBallots = 0;

  for (const b of data.ballots) {
    if (b.voter !== voter || b.year < f.yearFrom || b.year > f.yearTo || !f.awards.includes(b.award)) continue;
    totalBallots++;
    const panel = data.panel[`${b.year}|${b.award}`];
    if (!panel) continue;

    const expected = new Map<string, number>();
    const labels = new Map<string, string>();
    for (const [k, mean] of panel) {
      const i = k.lastIndexOf("|");
      const player = k.slice(0, i), team = k.slice(i + 1);
      const g = groupOf(player, team);
      expected.set(g, (expected.get(g) ?? 0) + mean);
      if (!labels.has(g)) labels.set(g, f.group === "team" ? team : player);
    }

    const actual = new Map<string, number>();
    const picks = new Map<string, { player: string; slot: string }[]>();
    for (const e of b.entries) {
      const g = groupOf(e.player, e.team);
      actual.set(g, (actual.get(g) ?? 0) + e.pts);
      const list = picks.get(g) ?? [];
      list.push({ player: e.player, slot: e.slot });
      picks.set(g, list);
    }

    for (const [g, exp] of expected) {
      if (exp <= 0) continue;
      const act = actual.get(g) ?? 0;
      let row = rows.get(g);
      if (!row) {
        row = { key: g, label: labels.get(g) ?? g, ballots: 0, net: 0, deltas: [] };
        rows.set(g, row);
      }
      row.ballots++;
      row.net += act - exp;
      row.deltas.push({
        year: b.year, award: b.award, picks: picks.get(g) ?? [],
        actual: act, expected: exp, delta: act - exp,
      });
    }
  }

  const kept = [...rows.values()].filter(r => r.ballots >= f.minBallots);
  for (const r of kept) r.deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { totalBallots, rows: kept };
}

let cache: Promise<LeanData> | null = null;
export function loadLeanData(): Promise<LeanData> {
  cache ??= fetch("./data/voters.json").then(r => r.json()).then(buildLeanData).catch(e => { cache = null; throw e; });
  return cache;
}
