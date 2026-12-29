import { useEffect, useMemo, useState } from "react";
import {
  computeLean, computeVoterLean, loadLeanData, slotLabel, TEAM_NAMES,
  type LeanData, type Target, type TargetLean, type VoterLean,
} from "../utils/lean";
import { AWARDS } from "../utils/constants";

type SortKey = "net" | "ballots";

interface LeanPageProps {
  onVoterClick: (voter: string) => void;
  initialVoter?: string | null;
}

const stripAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const fmt = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);

export function LeanPage({ onVoterClick, initialVoter }: LeanPageProps) {
  const [data, setData] = useState<LeanData | null>(null);
  const [error, setError] = useState(false);

  const [kind, setKind] = useState<"team" | "player" | "voter">(initialVoter ? "voter" : "team");
  const [voterName, setVoterName] = useState(initialVoter ?? "");
  const [voterInput, setVoterInput] = useState(initialVoter ?? "");
  const [showVoterSuggestions, setShowVoterSuggestions] = useState(false);
  const [group, setGroup] = useState<"team" | "player">("team");
  const [team, setTeam] = useState("LAL");
  const [player, setPlayer] = useState("");
  const [playerInput, setPlayerInput] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [awards, setAwards] = useState<string[] | null>(null); // null = all
  const [minBallots, setMinBallots] = useState(3);
  const [showTop, setShowTop] = useState(10); // 0 = all
  const [shot, setShot] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("net");
  const [sortDesc, setSortDesc] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Screenshot view: hide everything except the results card (Esc exits).
  useEffect(() => {
    if (!shot) return;
    document.body.classList.add("lean-shot");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShot(false); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("lean-shot");
      window.removeEventListener("keydown", onKey);
    };
  }, [shot]);

  useEffect(() => {
    loadLeanData().then(d => {
      setData(d);
      setYearFrom(d.years[0]);
      setYearTo(d.years[d.years.length - 1]);
    }).catch(() => setError(true));
  }, []);

  const awardOptions = useMemo(
    () => AWARDS.map(a => a.value).filter(a => !data || data.awards.includes(a)),
    [data]
  );
  const activeAwards = awards ?? awardOptions;

  const suggestions = useMemo(() => {
    if (!data || !playerInput) return [];
    const q = stripAccents(playerInput.toLowerCase());
    return data.players.filter(p => stripAccents(p.toLowerCase()).includes(q)).slice(0, 8);
  }, [data, playerInput]);

  const voterSuggestions = useMemo(() => {
    if (!data || !voterInput) return [];
    const q = stripAccents(voterInput.toLowerCase());
    return data.voters.filter(v => stripAccents(v.toLowerCase()).includes(q)).slice(0, 8);
  }, [data, voterInput]);

  const target: Target | null =
    kind === "team" ? { kind: "team", team } : kind === "player" && player ? { kind: "player", player } : null;

  const result = useMemo(() => {
    if (!data || !target || !yearFrom) return null;
    return computeLean(data, { target, yearFrom, yearTo, awards: activeAwards, minBallots });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, kind, team, player, yearFrom, yearTo, activeAwards.join(","), minBallots]);

  const voterResult = useMemo(() => {
    if (!data || kind !== "voter" || !voterName || !yearFrom) return null;
    const r = computeVoterLean(data, voterName, { yearFrom, yearTo, awards: activeAwards, minBallots, group });
    const toward = r.rows.filter(x => x.net > 0.005).sort((a, b) => b.net - a.net);
    const away = r.rows.filter(x => x.net < -0.005).sort((a, b) => a.net - b.net);
    return { totalBallots: r.totalBallots, toward, away };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, kind, voterName, group, yearFrom, yearTo, activeAwards.join(","), minBallots]);

  const rows = useMemo(() => {
    if (!result) return [];
    const sorted = [...result.rows].sort((a, b) => a[sortKey] - b[sortKey]);
    return sortDesc ? sorted.reverse() : sorted;
  }, [result, sortKey, sortDesc]);

  const shown = showTop ? rows.slice(0, showTop) : rows;

  const toggleAward = (a: string) => {
    const next = activeAwards.includes(a) ? activeAwards.filter(x => x !== a) : [...activeAwards, a];
    setAwards(next.length === awardOptions.length ? null : next);
  };

  const setSort = (k: SortKey) => {
    if (k === sortKey) setSortDesc(d => !d);
    else { setSortKey(k); setSortDesc(true); }
  };
  const arrow = (k: SortKey) => (sortKey === k ? (sortDesc ? " ▼" : " ▲") : "");

  const targetLabel = kind === "team" ? TEAM_NAMES[team] : player;

  return (
    <div>
      <div className="lean-noshot" style={{ marginBottom: "var(--spacing-2xl)" }}>
        <h1>Team, Player &amp; Voter Lean</h1>
        <p style={{ color: "var(--text-secondary)", marginBottom: "var(--spacing-xs)" }}>
          See which voters rank a team or player higher or lower than the rest of the panel, or what one voter leans toward
        </p>
        <p style={{ color: "var(--slate)", fontSize: "0.8rem", marginBottom: 0, opacity: 0.85 }}>
          Lean is a statistical deviation, not proof of bias. Writers who cover a team closely often
          score high for it, and small samples swing easily.
        </p>
      </div>

      <div className="filters lean-noshot">
        <div className="filter-group">
          <label className="filter-label" htmlFor="lean-kind">Look at</label>
          <select id="lean-kind" value={kind} onChange={e => { setKind(e.target.value as "team" | "player" | "voter"); setExpanded(null); }}>
            <option value="team">A team</option>
            <option value="player">A player</option>
            <option value="voter">A voter</option>
          </select>
        </div>

        {kind === "voter" ? (
          <>
            <div className="filter-group" style={{ position: "relative" }}>
              <label className="filter-label" htmlFor="lean-voter">Voter</label>
              <input
                id="lean-voter"
                placeholder="Search voter name..."
                value={voterInput}
                onChange={e => { setVoterInput(e.target.value); setShowVoterSuggestions(true); }}
                onFocus={() => setShowVoterSuggestions(true)}
                onBlur={() => setTimeout(() => setShowVoterSuggestions(false), 150)}
              />
              {showVoterSuggestions && voterSuggestions.length > 0 && (
                <div className="voter-autocomplete-dropdown">
                  {voterSuggestions.map(v => (
                    <div key={v} className="voter-autocomplete-item"
                      onMouseDown={() => { setVoterName(v); setVoterInput(v); setExpanded(null); setShowVoterSuggestions(false); }}>
                      {v}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="filter-group">
              <label className="filter-label" htmlFor="lean-group">Group by</label>
              <select id="lean-group" value={group} onChange={e => { setGroup(e.target.value as "team" | "player"); setExpanded(null); }}>
                <option value="team">Teams</option>
                <option value="player">Players</option>
              </select>
            </div>
          </>
        ) : kind === "team" ? (
          <div className="filter-group">
            <label className="filter-label" htmlFor="lean-team">Team</label>
            <select id="lean-team" value={team} onChange={e => { setTeam(e.target.value); setExpanded(null); }}>
              {(data?.teams ?? Object.keys(TEAM_NAMES)).map(t => (
                <option key={t} value={t}>{TEAM_NAMES[t] ?? t}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="filter-group" style={{ position: "relative" }}>
            <label className="filter-label" htmlFor="lean-player">Player</label>
            <input
              id="lean-player"
              placeholder="Search player name..."
              value={playerInput}
              onChange={e => { setPlayerInput(e.target.value); setShowSuggestions(true); }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="voter-autocomplete-dropdown">
                {suggestions.map(p => (
                  <div key={p} className="voter-autocomplete-item"
                    onMouseDown={() => { setPlayer(p); setPlayerInput(p); setExpanded(null); setShowSuggestions(false); }}>
                    {p}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="filter-group">
          <label className="filter-label" htmlFor="lean-from">From</label>
          <select id="lean-from" value={yearFrom} onChange={e => setYearFrom(e.target.value)}>
            {data?.years.filter(y => y <= yearTo).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label className="filter-label" htmlFor="lean-to">To</label>
          <select id="lean-to" value={yearTo} onChange={e => setYearTo(e.target.value)}>
            {data?.years.filter(y => y >= yearFrom).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>

        <div className="filter-group">
          <label className="filter-label" htmlFor="lean-min">Min ballots</label>
          <input id="lean-min" type="number" min={1} max={100} value={minBallots}
            onChange={e => setMinBallots(Math.max(1, Number(e.target.value) || 1))} />
        </div>

        <div className="filter-group">
          <label className="filter-label" htmlFor="lean-show">Show</label>
          <select id="lean-show" value={showTop} onChange={e => setShowTop(Number(e.target.value))}>
            <option value={5}>Top 5</option>
            <option value={10}>Top 10</option>
            <option value={25}>Top 25</option>
            <option value={50}>Top 50</option>
            <option value={0}>All</option>
          </select>
        </div>
      </div>

      <div className="lean-awards lean-noshot">
        {awardOptions.map(a => (
          <button key={a} className={`lean-chip${activeAwards.includes(a) ? " active" : ""}`} onClick={() => toggleAward(a)}>
            {a}
          </button>
        ))}
      </div>

      {((kind !== "voter" && result && rows.length > 0) ||
        (kind === "voter" && voterResult && (voterResult.toward.length > 0 || voterResult.away.length > 0))) && (
        <button className="lean-shot-btn lean-noshot" onClick={() => setShot(true)}>Screenshot view</button>
      )}

      {error ? (
        <div className="lean-empty">Unable to load data. Please try again.</div>
      ) : !data ? (
        <div className="loading"><div className="loader"></div>Loading ballots...</div>
      ) : kind === "voter" ? (
        !voterName ? (
          <div className="lean-empty">Pick a voter to see which teams and players they lean toward or away from.</div>
        ) : voterResult && (voterResult.toward.length > 0 || voterResult.away.length > 0) ? (
          <>
            <div className="lean-card">
              <h2 className="lean-card-title">Lean Score</h2>
              <p className="lean-card-line">Years: {yearFrom === yearTo ? yearFrom : `${yearFrom}-${yearTo}`}</p>
              <p className="lean-card-line">Voter: {voterName}</p>
              {data.affiliation[voterName] && <p className="lean-card-sub">{data.affiliation[voterName]}</p>}
              {awards && <p className="lean-card-sub">{activeAwards.join(", ")} only</p>}
              <TargetTable title={`Leans toward (${group === "team" ? "teams" : "players"})`} rows={voterResult.toward}
                group={group} showTop={showTop} expanded={expanded} setExpanded={setExpanded} />
              <TargetTable title={`Leans away from (${group === "team" ? "teams" : "players"})`} rows={voterResult.away}
                group={group} showTop={showTop} expanded={expanded} setExpanded={setExpanded} />
              <p className="lean-card-foot">
                Net pts: points {voterName} gave each {group} minus the panel average, summed over ballots · veijayraj.github.io/nba-voter-search
              </p>
            </div>
            {shot && <p className="lean-shot-hint">Press Esc to exit screenshot view</p>}
            <p className="lean-footnote lean-noshot">
              {voterName} cast {voterResult.totalBallots} ballots in this filter. “Ballots” counts the ballots where the panel gave that
              {" "}{group} any votes, out of those. “Net pts” is the voter's points minus the panel average, summed over those ballots
              (omissions count as 0). Only {group === "team" ? "teams" : "players"} with at least {minBallots} such ballots are listed.
              Points: MVP 5-4-3-2-1; other ranked awards 3-2-1; All-NBA 5/3/1 by team; All-Defensive and All-Rookie 2/1.
              2023 All-NBA and All-Defensive are excluded because that data is flagged incomplete.
            </p>
          </>
        ) : (
          <div className="lean-empty">
            {voterResult && voterResult.totalBallots === 0
              ? `${voterName} has no ballots in these filters.`
              : "No teams or players meet the minimum ballots. Try a wider year range or a lower minimum."}
          </div>
        )
      ) : !target ? (
        <div className="lean-empty">Pick a player to see which voters favor or criticize them.</div>
      ) : result && rows.length > 0 ? (
        <>
          <div className="lean-card">
          <h2 className="lean-card-title">Lean Score</h2>
          <p className="lean-card-line">Years: {yearFrom === yearTo ? yearFrom : `${yearFrom}-${yearTo}`}</p>
          <p className="lean-card-line">{kind === "team" ? "Team" : "Player"}: {targetLabel}</p>
          {awards && <p className="lean-card-sub">{activeAwards.join(", ")} only</p>}
          <div className="vote-table-wrapper">
            <table className="vote-table lean-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Voter</th>
                  <th className="lean-sortable" onClick={() => setSort("net")}>Net pts{arrow("net")}</th>
                  <th className="lean-sortable" onClick={() => setSort("ballots")}
                    title="Ballots where the panel gave this team/player any votes, out of all ballots the voter cast in the filter">Ballots{arrow("ballots")}</th>
                  <th>Outlet</th>
                  <th title="Hover a row's cell to see the votes that moved the score most">Top votes</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <LeanRow key={r.voter} r={r} rank={i + 1} targetLabel={targetLabel} up={shown.length > 4 && i >= shown.length - 2}
                    open={expanded === r.voter}
                    onToggle={() => setExpanded(expanded === r.voter ? null : r.voter)}
                    onVoterClick={onVoterClick} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="lean-card-foot">
            Net pts: points a voter gave {targetLabel} minus the panel average, summed over ballots · veijayraj.github.io/nba-voter-search
          </p>
          </div>
          {shot && <p className="lean-shot-hint">Press Esc to exit screenshot view</p>}
          <p className="lean-footnote lean-noshot">
            Points: MVP 5-4-3-2-1; other ranked awards 3-2-1; All-NBA 5/3/1 by team; All-Defensive and All-Rookie 2/1.
            “Ballots” counts the ballots where the panel gave {targetLabel} any votes, out of all the voter cast; the rest
            can't move the score. “Net pts” is the voter's points for {targetLabel} minus the panel average, summed over every ballot in which the
            panel gave {targetLabel} any votes (omissions count as 0). 2023 All-NBA and All-Defensive are excluded because
            that data is flagged incomplete. A few 2015 picks without a team are skipped.
          </p>
        </>
      ) : (
        <div className="lean-empty">No voters match these filters. Try a wider year range or a lower minimum.</div>
      )}
    </div>
  );
}

function LeanRow({ r, rank, targetLabel, up, open, onToggle, onVoterClick }: {
  r: VoterLean; rank: number; targetLabel: string; up: boolean; open: boolean;
  onToggle: () => void; onVoterClick: (v: string) => void;
}) {
  const tone = r.net > 0.05 ? "lean-pos" : r.net < -0.05 ? "lean-neg" : "";
  // The two ballots that moved this voter's score most in the direction they lean.
  const dir = r.net >= 0 ? 1 : -1;
  const top = r.deltas.filter(d => d.delta * dir > 0.005).slice(0, 2);
  return (
    <>
      <tr className="lean-row" onClick={onToggle}>
        <td>{rank}</td>
        <td>
          <span className="voter-link" onClick={e => { e.stopPropagation(); onVoterClick(r.voter); }}>{r.voter}</span>
        </td>
        <td className={tone}>{fmt(r.net)}</td>
        <td>{r.ballots} <span className="lean-of">of {r.totalBallots}</span></td>
        <td>{r.affiliation}</td>
        <td className="lean-hover-cell" tabIndex={0} onClick={e => e.stopPropagation()}>
          <span className="lean-hover-trigger">View</span>
          <div className={`lean-popup${up ? " up" : ""}`}>
            <div className="lean-popup-title">
              Biggest votes {dir > 0 ? "for" : "against"} {targetLabel}
            </div>
            {top.length === 0 && <div>No standout votes</div>}
            {top.map(d => (
              <div key={`${d.year}${d.award}`} className="lean-popup-item">
                <strong>{d.year} {d.award}</strong>
                <div>{d.picks.length ? d.picks.map(p => `${p.player} (${slotLabel(d.award, p.slot)})`).join(", ") : "Not listed"}</div>
                <div className="lean-popup-math">
                  {d.actual} pts vs {d.expected.toFixed(2)} panel avg ({fmt(d.delta)})
                </div>
              </div>
            ))}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="lean-detail">
          <td colSpan={6}>
            <table className="lean-subtable">
              <thead>
                <tr><th>Season</th><th>Award</th><th>Their picks</th><th>Their pts</th><th>Panel avg</th><th>Diff</th></tr>
              </thead>
              <tbody>
                {r.deltas.filter(d => Math.abs(d.delta) >= 0.005).map(d => (
                  <tr key={`${d.year}${d.award}`}>
                    <td>{d.year}</td>
                    <td>{d.award}</td>
                    <td>{d.picks.length ? d.picks.map(p => `${p.player} (${slotLabel(d.award, p.slot)})`).join(", ") : "not listed"}</td>
                    <td>{d.actual}</td>
                    <td>{d.expected.toFixed(2)}</td>
                    <td className={d.delta > 0 ? "lean-pos" : "lean-neg"}>{fmt(d.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}

function TargetTable({ title, rows, group, showTop, expanded, setExpanded }: {
  title: string; rows: TargetLean[]; group: "team" | "player"; showTop: number;
  expanded: string | null; setExpanded: (k: string | null) => void;
}) {
  const shown = showTop ? rows.slice(0, showTop) : rows;
  const id = (k: string) => `${title}|${k}`;
  return (
    <div className="lean-voter-section">
      <h3 className="lean-section-title">{title}</h3>
      {shown.length === 0 ? (
        <p className="lean-card-sub">None</p>
      ) : (
        <div className="vote-table-wrapper">
          <table className="vote-table lean-table lean-target-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>{group === "team" ? "Team" : "Player"}</th>
                <th>Net pts</th>
                <th title="Ballots where the panel gave this team/player any votes">Ballots</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const open = expanded === id(r.key);
                return (
                  <TargetRow key={r.key} r={r} rank={i + 1} group={group} open={open}
                    onToggle={() => setExpanded(open ? null : id(r.key))} />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TargetRow({ r, rank, group, open, onToggle }: {
  r: TargetLean; rank: number; group: "team" | "player"; open: boolean; onToggle: () => void;
}) {
  const tone = r.net > 0.05 ? "lean-pos" : r.net < -0.05 ? "lean-neg" : "";
  return (
    <>
      <tr className="lean-row" onClick={onToggle}>
        <td>{rank}</td>
        <td><span className="lean-target-name">{group === "team" ? (TEAM_NAMES[r.label] ?? r.label) : r.label}</span></td>
        <td className={tone}>{fmt(r.net)}</td>
        <td>{r.ballots}</td>
      </tr>
      {open && (
        <tr className="lean-detail">
          <td colSpan={4}>
            <table className="lean-subtable">
              <thead>
                <tr><th>Season</th><th>Award</th><th>Their picks</th><th>Their pts</th><th>Panel avg</th><th>Diff</th></tr>
              </thead>
              <tbody>
                {r.deltas.filter(d => Math.abs(d.delta) >= 0.005).map(d => (
                  <tr key={`${d.year}${d.award}`}>
                    <td>{d.year}</td>
                    <td>{d.award}</td>
                    <td>{d.picks.length ? d.picks.map(p => `${p.player} (${slotLabel(d.award, p.slot)})`).join(", ") : "not listed"}</td>
                    <td>{d.actual}</td>
                    <td>{d.expected.toFixed(2)}</td>
                    <td className={d.delta > 0 ? "lean-pos" : "lean-neg"}>{fmt(d.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}
