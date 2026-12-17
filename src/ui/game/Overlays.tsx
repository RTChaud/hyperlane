import { COLOR_HEX } from '../../engine/data/colors';
import type { PlayerView } from '../../engine/intel';
import type { GameEvent, GameState } from '../../engine/types';
import { chooseSpectate, leaveToMenu, playAgain, go } from '../controller';
import { num } from '../format';
import { Icon } from '../icons';
import { Button, PlayerLogo } from '../components/common';
import { describeEvent } from './events';

export function TurnReport({ events, turn, onLocate, onDismiss }: { events: GameEvent[]; turn: number; onLocate: (planetId: string) => void; onDismiss: () => void }) {
  return (
    <div className="modal-wrap">
      <div className="scrim" onClick={onDismiss} />
      <div className="modal report" role="dialog" aria-label="Turn report">
        <div className="report-head">
          <h3>Turn {turn} report</h3>
          <span className="muted small">{events.length} event{events.length === 1 ? '' : 's'}</span>
        </div>
        <div className="report-list">
          {events.map((e) => {
            const d = describeEvent(e);
            return (
              <button key={e.id} type="button" className={`report-item ev-${d.tone}`} onClick={() => e.planetId && onLocate(e.planetId)} disabled={!e.planetId}>
                <span className="report-icon">
                  <Icon name={d.icon} size={18} />
                </span>
                <span className="grow">
                  <span className="report-title">{d.title}</span>
                  {d.subject && <strong className="report-subject">{d.subject}</strong>}
                  {d.lines.map((l) => (
                    <small key={l}>{l}</small>
                  ))}
                </span>
                {e.planetId && <Icon name="locate" size={16} />}
              </button>
            );
          })}
        </div>
        <Button variant="primary" className="wide" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}

export function Handoff({ name, color, onContinue }: { name: string; color: string; onContinue: () => void }) {
  return (
    <div className="handoff">
      <div className="handoff-card">
        <span className="handoff-logo" style={{ borderColor: color, color }}>
          <Icon name="user" size={30} />
        </span>
        <p className="muted">Pass the device to</p>
        <h2 style={{ color }}>{name}</h2>
        <p className="muted small">Other players should look away. Your orders and intelligence stay private.</p>
        <Button variant="primary" className="wide" onClick={onContinue}>
          I am {name}
        </Button>
        <Button variant="ghost" className="wide" onClick={() => void leaveToMenu()}>
          Main menu
        </Button>
      </div>
    </div>
  );
}

export function EliminatedDialog({ name }: { name: string }) {
  return (
    <div className="modal-wrap">
      <div className="scrim" />
      <div className="modal" role="alertdialog">
        <h3>{name} is out of the game</h3>
        <p>You can keep watching the remaining players or return to the main menu. The game stays saved.</p>
        <div className="modal-actions">
          <Button onClick={() => void leaveToMenu()}>Main menu</Button>
          <Button variant="primary" icon="eye" onClick={chooseSpectate}>
            Spectate
          </Button>
        </div>
      </div>
    </div>
  );
}

export function GameOver({ game, view, onClose, onStats }: { game: GameState; view: PlayerView; onClose: () => void; onStats: () => void }) {
  const result = game.result;
  if (!result) return null;
  const humans = game.players.filter((p) => p.isHuman);
  const winners = result.winnerIds.map((id) => game.players.find((p) => p.id === id)?.name ?? '').filter(Boolean);
  let title = result.outcome === 'draw' ? 'Draw' : `${winners[0]} wins`;
  let tone = 'neutral';
  if (humans.length === 1) {
    const h = humans[0];
    if (result.outcome === 'victory' && result.winnerIds.includes(h.id)) {
      title = 'Victory';
      tone = 'good';
    } else if (result.outcome === 'draw' && (result.winnerIds.length === 0 || result.winnerIds.includes(h.id))) {
      title = 'Draw';
    } else {
      title = 'Defeat';
      tone = 'bad';
    }
  }
  const reason =
    result.reason === 'conquest'
      ? `${winners[0]} is the last empire standing.`
      : result.reason === 'turnLimit'
        ? result.outcome === 'draw'
          ? `Turn limit reached. ${winners.length ? `Tied: ${winners.join(', ')}.` : ''}`
          : `Turn limit reached. ${winners[0]} leads on planets.`
        : 'No players remain.';
  const byId = new Map(view.players.map((p) => [p.id, p]));
  return (
    <div className="gameover">
      <div className="gameover-card">
        <div className={`gameover-title tone-${tone}`}>
          <Icon name={tone === 'bad' ? 'warning' : 'trophy'} size={30} />
          <h2>{title}</h2>
        </div>
        <p className="muted">{reason}</p>
        <p className="muted small">{result.endedTurn - 1} turns played</p>
        <div className="table-wrap">
          <table className="data-table final-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Player</th>
                <th>Planets</th>
                <th>Prod.</th>
                <th>Ships</th>
                <th>Won</th>
                <th>Lost</th>
                <th>Destroyed</th>
                <th>Lost ships</th>
                <th>Captured</th>
                <th>Planets lost</th>
              </tr>
            </thead>
            <tbody>
              {result.rankings.map((r) => {
                const p = byId.get(r.playerId);
                const s = game.stats[r.playerId];
                if (!p) return null;
                return (
                  <tr key={r.playerId} className={r.status !== 'active' ? 'out' : ''}>
                    <td>{r.rank}</td>
                    <td className="name-cell">
                      <PlayerLogo name={p.name} color={p.color} size={20} /> {p.name}
                    </td>
                    <td>{r.planets}</td>
                    <td>{r.production}</td>
                    <td>{num(r.ships)}</td>
                    <td>{s.battlesWon}</td>
                    <td>{s.battlesLost}</td>
                    <td>{num(s.shipsDestroyed)}</td>
                    <td>{num(s.shipsLost)}</td>
                    <td>{s.planetsConquered}</td>
                    <td>{s.planetsLost}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="gameover-actions">
          <Button icon="chart" onClick={onStats}>
            View Statistics
          </Button>
          <Button icon="planet" onClick={onClose}>
            View Final Galaxy
          </Button>
          <Button variant="primary" icon="refresh" onClick={() => void playAgain()}>
            Play Again With Same Settings
          </Button>
          <Button icon="plus" onClick={() => go('newGame')}>
            New Game
          </Button>
          <Button variant="ghost" icon="exit" onClick={() => void leaveToMenu()}>
            Main Menu
          </Button>
        </div>
      </div>
    </div>
  );
}

export function playerHex(view: PlayerView, id: string | null): string {
  const p = view.players.find((x) => x.id === id);
  return p ? COLOR_HEX[p.color] : '#8b95a7';
}
