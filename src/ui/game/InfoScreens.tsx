import { useState } from 'react';
import { COMBAT_UPSET_PROBABILITY, STARTING_PLANET, NEUTRAL_PLANET } from '../../engine/config';
import { COLOR_HEX } from '../../engine/data/colors';
import type { PlayerView } from '../../engine/intel';
import type { ChartMetric } from '../../engine/stats';
import type { GameState, PlayerStats } from '../../engine/types';
import { num } from '../format';
import { Icon } from '../icons';
import { Empty, Panel, PlayerLogo, Segmented, Sheet } from '../components/common';
import { LineChart } from '../components/LineChart';
import { describeEvent, visibleEvents } from './events';

const METRICS: { value: ChartMetric; label: string }[] = [
  { value: 'planets', label: 'Planets' },
  { value: 'production', label: 'Production' },
  { value: 'totalShips', label: 'Ships' },
  { value: 'shipsDestroyed', label: 'Destroyed' },
  { value: 'shipsLost', label: 'Lost' },
];

const COUNTERS: { key: keyof PlayerStats; label: string }[] = [
  { key: 'shipsProduced', label: 'Ships produced' },
  { key: 'shipsDestroyed', label: 'Ships destroyed' },
  { key: 'shipsLost', label: 'Ships lost' },
  { key: 'planetsConquered', label: 'Planets conquered' },
  { key: 'planetsLost', label: 'Planets lost' },
  { key: 'battlesWon', label: 'Battles won' },
  { key: 'battlesLost', label: 'Battles lost' },
  { key: 'successfulAttacks', label: 'Successful attacks' },
  { key: 'failedAttacks', label: 'Failed attacks' },
  { key: 'successfulDefences', label: 'Successful defences' },
  { key: 'failedDefences', label: 'Failed defences' },
  { key: 'fleetsDeployed', label: 'Fleets deployed' },
];

export function GameStatsScreen({ game, view, onClose }: { game: GameState; view: PlayerView; onClose: () => void }) {
  const [metric, setMetric] = useState<ChartMetric>('planets');
  const visible = (id: string) => view.omniscient || id === view.viewerId;
  const players = view.players;
  const chartPlayers = players.filter((p) => metric === 'planets' || visible(p.id));
  const turns = game.snapshots.map((s) => s.turn);
  const series = chartPlayers.map((p) => ({
    id: p.id,
    label: p.name,
    color: COLOR_HEX[p.color],
    values: game.snapshots.map((s) => s.players[p.id]?.[metric] ?? null),
  }));
  const counterPlayers = players.filter((p) => visible(p.id));

  return (
    <Panel title="Game Statistics" onClose={onClose}>
      <div className="table-wrap">
        <table className="data-table stats-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Planets</th>
              <th>Prod.</th>
              <th>Stationed</th>
              <th>Transit</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} className={p.status !== 'active' ? 'out' : ''}>
                <td className="name-cell">
                  <PlayerLogo name={p.name} color={p.color} size={20} dim={p.status !== 'active'} /> {p.name}
                  {p.status !== 'active' && <small className="muted"> {p.status === 'surrendered' ? 'surrendered' : 'eliminated'}</small>}
                </td>
                <td>{p.planetCount}</td>
                <td>{p.production ?? '—'}</td>
                <td>{num(p.stationed ?? null).replace('?', '—')}</td>
                <td>{num(p.inTransit ?? null).replace('?', '—')}</td>
                <td>{p.stationed !== null && p.inTransit !== null ? num(p.stationed + p.inTransit) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!view.omniscient && <p className="muted small">Fog of war hides rival production and fleets. Full statistics appear when the game ends.</p>}

      <h3 className="section-title">History</h3>
      <Segmented small value={metric} options={METRICS} onChange={setMetric} />
      {turns.length > 1 ? <LineChart turns={turns} series={series} /> : <p className="muted small">Charts appear after the first turn.</p>}

      <h3 className="section-title">Details</h3>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th />
              {counterPlayers.map((p) => (
                <th key={p.id}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COUNTERS.map((c) => (
              <tr key={c.key}>
                <td className="name-cell">{c.label}</td>
                {counterPlayers.map((p) => (
                  <td key={p.id}>{num(game.stats[p.id]?.[c.key] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function TurnHistoryScreen({ game, view, onClose, onLocate }: { game: GameState; view: PlayerView; onClose: () => void; onLocate: (planetId: string) => void }) {
  const events = visibleEvents(game, view.omniscient ? null : view.viewerId);
  const turns = Array.from(new Set(events.map((e) => e.turn))).sort((a, b) => b - a);
  const playerName = (id: string | null) => view.players.find((p) => p.id === id)?.name;
  return (
    <Panel title="Turn History" onClose={onClose}>
      {turns.length === 0 && <Empty icon="history" title="Nothing has happened yet" text="Battles, captures and other events will be listed here." />}
      {turns.map((t) => (
        <div key={t} className="history-turn">
          <h4>Turn {t}</h4>
          {events
            .filter((e) => e.turn === t)
            .map((e) => {
              const d = describeEvent(e);
              return (
                <button key={e.id} type="button" className={`event-row ev-${d.tone}`} onClick={() => e.planetId && onLocate(e.planetId)} disabled={!e.planetId}>
                  <Icon name={d.icon} size={18} />
                  <span className="grow">
                    <strong>
                      {d.title}
                      {d.subject ? `: ${d.subject}` : ''}
                    </strong>
                    <small>{d.lines.join(' · ')}</small>
                    {view.omniscient && e.recipientId && <small className="muted">{playerName(e.recipientId)}</small>}
                  </span>
                  {e.planetId && <Icon name="locate" size={16} />}
                </button>
              );
            })}
        </div>
      ))}
    </Panel>
  );
}

export function RulesSheet({ game, onClose }: { game: GameState; onClose: () => void }) {
  const r = game.rules;
  return (
    <Sheet title="Game Rules" onClose={onClose} modal tall>
      <div className="rules">
        <div className="stat-grid two compact">
          <div className="stat">
            <span className="stat-label">Fog of war</span>
            <span className="stat-value">{r.fogOfWar ? 'On' : 'Off'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Fleet speed</span>
            <span className="stat-value">{r.fleetSpeed} units/turn</span>
          </div>
          <div className="stat">
            <span className="stat-label">Turn limit</span>
            <span className="stat-value">{r.turnLimit ?? 'None'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Galaxy</span>
            <span className="stat-value">
              {game.galaxy.width} × {game.galaxy.height}, {game.planets.length} planets
            </span>
          </div>
        </div>
        <h4>Turns</h4>
        <p>Everyone plans at the same time using the same start-of-turn situation. When all players have ended their turn, fleets depart, owned planets produce ships, the turn advances and arriving fleets fight.</p>
        <h4>Travel</h4>
        <p>Travel time is the distance divided by fleet speed, rounded up (minimum one turn). Fleets cannot be recalled or redirected.</p>
        <h4>Combat</h4>
        <p>
          Strength is ships × score. Attackers use the attack score of the planet they left; defenders use the planet's defence score. The stronger side wins {Math.round((1 - COMBAT_UPSET_PROBABILITY) * 100)}% of the time.
          Survivors are the remaining strength converted back into ships. An upset or a tie leaves one ship.
        </p>
        <p>Fleets from one player arriving together combine. Several players attacking the same planet fight one battle together.</p>
        <h4>Planets</h4>
        <p>
          Home planets start with {STARTING_PLANET.ships} ships, produce {STARTING_PLANET.production} per turn, and have {STARTING_PLANET.attack}% attack and {STARTING_PLANET.defence}% defence. Neutral planets have {NEUTRAL_PLANET.ships[0]}–{NEUTRAL_PLANET.ships[1]} ships and
          do not produce until captured.
        </p>
        {r.fogOfWar && (
          <>
            <h4>Fog of war</h4>
            <p>Ownership is always visible. Enemy fleets are hidden. Attacking a planet reveals its production and scores permanently, and shows its garrison at that moment.</p>
          </>
        )}
        <h4>Winning</h4>
        <p>A player is eliminated with no planets and no fleets left. The last player standing wins{r.turnLimit ? `; at the turn limit, most planets wins, then production, then ships` : ''}.</p>
      </div>
    </Sheet>
  );
}
