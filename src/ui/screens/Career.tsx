import { useEffect, useState } from 'react';
import { computeCareer, type RateRow } from '../../engine/career';
import type { CompletedGameRecord } from '../../engine/save';
import { go, repo, toast } from '../controller';
import { dateTime, num } from '../format';
import { Button, confirmAction, Empty, IconButton, Stat } from '../components/common';

const DIFF_LABEL: Record<string, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', mixed: 'Mixed', none: 'No AI' };

function RateTable({ title, rows, label }: { title: string; rows: RateRow[]; label: (k: string) => string }) {
  if (!rows.length) return null;
  return (
    <div className="card">
      <h3 className="card-title">{title}</h3>
      <table className="mini-table">
        <thead>
          <tr>
            <th />
            <th>Games</th>
            <th>Wins</th>
            <th>Win rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{label(r.key)}</td>
              <td>{r.games}</td>
              <td>{r.wins}</td>
              <td>{r.rate.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Career() {
  const [records, setRecords] = useState<CompletedGameRecord[] | null>(null);
  useEffect(() => {
    repo.listRecords().then(setRecords).catch(() => setRecords([]));
  }, []);
  const stats = records ? computeCareer(records) : null;

  return (
    <main className="screen page">
      <header className="page-head">
        <IconButton icon="back" label="Back" onClick={() => go('menu')} />
        <h1>Statistics</h1>
        <span className="head-spacer" />
      </header>
      <div className="page-body">
        {stats && stats.gamesPlayed === 0 && (
          <Empty icon="chart" title="No completed games yet" text="Finish a game with at least one human player to build your career record." />
        )}
        {stats && stats.gamesPlayed > 0 && (
          <>
            <div className="stat-grid">
              <Stat label="Played" value={stats.gamesPlayed} />
              <Stat label="Won" value={stats.gamesWon} tone="good" />
              <Stat label="Lost" value={stats.gamesLost} tone="bad" />
              <Stat label="Drawn" value={stats.gamesDrawn} />
              <Stat label="Win rate" value={`${stats.winPercentage.toFixed(0)}%`} tone="accent" />
              <Stat label="Avg length" value={`${stats.averageGameLength.toFixed(0)} turns`} />
              <Stat label="Fastest win" value={stats.fastestVictory !== null ? `${stats.fastestVictory} turns` : '—'} />
              <Stat label="Longest game" value={stats.longestGame !== null ? `${stats.longestGame} turns` : '—'} />
            </div>
            <div className="card">
              <h3 className="card-title">Combat</h3>
              <div className="stat-grid">
                <Stat label="Planets conquered" value={num(stats.planetsConquered)} />
                <Stat label="Planets lost" value={num(stats.planetsLost)} />
                <Stat label="Ships produced" value={num(stats.shipsProduced)} />
                <Stat label="Ships destroyed" value={num(stats.shipsDestroyed)} />
                <Stat label="Ships lost" value={num(stats.shipsLost)} />
                <Stat label="Battles won" value={num(stats.battlesWon)} />
                <Stat label="Battles lost" value={num(stats.battlesLost)} />
                <Stat label="Battle win rate" value={`${stats.battleWinPercentage.toFixed(0)}%`} />
              </div>
              {stats.favouriteSpecies && <p className="muted small">Most played species: {stats.favouriteSpecies}</p>}
            </div>
            <RateTable title="Win rate by species" rows={stats.bySpecies} label={(k) => k} />
            <RateTable title="Win rate by AI difficulty" rows={stats.byDifficulty} label={(k) => DIFF_LABEL[k] ?? k} />
            <RateTable title="Win rate by opponents" rows={stats.byOpponents} label={(k) => `${k} opponent${k === '1' ? '' : 's'}`} />
          </>
        )}
        {records && records.length > 0 && (
          <>
            <h3 className="section-title">Completed games</h3>
            {records.map((r) => (
              <article key={r.gameId} className="record-card">
                <div className="save-title">
                  <strong>{r.name}</strong>
                  <span className="chip chip-muted">{r.aiOnly ? 'AI only' : r.humans.map((h) => `${h.name}: ${h.result === 'win' ? 'Won' : h.result === 'draw' ? 'Draw' : 'Lost'}`).join(' · ')}</span>
                </div>
                <div className="save-meta">
                  <span>{dateTime(r.completedAt)}</span>
                  <span>{r.playerCount} players</span>
                  <span>
                    {r.width} × {r.height}, {r.planetCount} planets
                  </span>
                  <span>{DIFF_LABEL[r.difficulty]}</span>
                  <span>Fog {r.fogOfWar ? 'on' : 'off'}</span>
                  <span>{r.turns} turns</span>
                  <span>Winner: {r.outcome === 'draw' ? 'Draw' : r.winnerNames.join(', ')}</span>
                </div>
              </article>
            ))}
            <div className="btn-row center">
              <Button
                variant="danger"
                icon="trash"
                onClick={() =>
                  confirmAction({
                    title: 'Reset career statistics?',
                    message: 'All completed game records will be deleted. Saved games are not affected. This cannot be undone.',
                    confirmLabel: 'Reset',
                    danger: true,
                    onConfirm: async () => {
                      await repo.resetCareer();
                      setRecords([]);
                      toast('Career statistics reset.');
                    },
                  })
                }
              >
                Reset career statistics
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
