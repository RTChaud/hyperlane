import { useState } from 'react';
import { reservedShips } from '../../engine/fleets';
import type { PlayerView } from '../../engine/intel';
import type { GameState } from '../../engine/types';
import { num } from '../format';
import { Icon } from '../icons';
import { Button, Empty, Panel, Sheet, Stat } from '../components/common';

type Col = 'name' | 'ships' | 'available' | 'production' | 'attack' | 'defence' | 'incoming' | 'outgoing';

const COLS: { key: Col; label: string }[] = [
  { key: 'name', label: 'Planet' },
  { key: 'ships', label: 'Ships' },
  { key: 'available', label: 'Avail.' },
  { key: 'production', label: 'Prod.' },
  { key: 'attack', label: 'Att.' },
  { key: 'defence', label: 'Def.' },
  { key: 'incoming', label: 'In' },
  { key: 'outgoing', label: 'Out' },
];

export function PlanetsScreen({
  game,
  view,
  onClose,
  onLocate,
  onDetails,
  onSend,
  onStanding,
  onCombat,
}: {
  game: GameState;
  view: PlayerView;
  onClose: () => void;
  onLocate: (id: string) => void;
  onDetails: (id: string) => void;
  onSend: (id: string) => void;
  onStanding: (id: string) => void;
  onCombat: (id: string) => void;
}) {
  const me = view.viewerId as string;
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 }>({ col: 'available', dir: -1 });
  const [actionFor, setActionFor] = useState<string | null>(null);
  const editable = view.phase === 'planning' && !view.committed;
  const rows = view.planets
    .filter((p) => p.ownerId === me)
    .map((p) => {
      const reserved = reservedShips(game, p.id, me);
      return {
        id: p.id,
        name: p.name,
        ships: p.ships ?? 0,
        available: (p.ships ?? 0) - reserved,
        production: p.production ?? 0,
        attack: p.attack ?? 0,
        defence: p.defence ?? 0,
        incoming: view.fleets.filter((f) => f.ownerId === me && f.destinationId === p.id).reduce((s, f) => s + f.ships, 0),
        outgoing: reserved,
      };
    });
  rows.sort((a, b) => {
    const k = sort.col;
    const r = k === 'name' ? a.name.localeCompare(b.name) : (a[k] as number) - (b[k] as number);
    return r * sort.dir || a.name.localeCompare(b.name);
  });
  const travelling = view.fleets.filter((f) => f.ownerId === me).reduce((s, f) => s + f.ships, 0);
  const selected = rows.find((r) => r.id === actionFor);

  return (
    <Panel title="Planets" onClose={onClose}>
      <div className="stat-grid four compact">
        <Stat label="Planets" value={rows.length} />
        <Stat label="Stationed" value={num(rows.reduce((s, r) => s + r.ships, 0))} />
        <Stat label="Travelling" value={num(travelling)} />
        <Stat label="Production" value={`${rows.reduce((s, r) => s + r.production, 0)}/turn`} tone="accent" />
      </div>
      {rows.length === 0 ? (
        <Empty icon="planet" title="You own no planets" text="Fleets still in transit can capture a new home." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.key} className={sort.col === c.key ? 'sorted' : ''}>
                    <button type="button" onClick={() => setSort((s) => ({ col: c.key, dir: s.col === c.key ? ((-s.dir) as 1 | -1) : c.key === 'name' ? 1 : -1 }))}>
                      {c.label}
                      {sort.col === c.key && <Icon name="chevronDown" size={12} className={sort.dir === 1 ? 'flip' : ''} />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => setActionFor(r.id)}>
                  <td className="name-cell">{r.name}</td>
                  <td>{num(r.ships)}</td>
                  <td className="accent">{num(r.available)}</td>
                  <td>{r.production}</td>
                  <td>{r.attack}%</td>
                  <td>{r.defence}%</td>
                  <td>{r.incoming || '—'}</td>
                  <td>{r.outgoing || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected && (
        <Sheet title={selected.name} subtitle={`${num(selected.available)} available of ${num(selected.ships)}`} onClose={() => setActionFor(null)} modal>
          <div className="action-grid">
            <Button icon="locate" onClick={() => onLocate(selected.id)}>
              Locate
            </Button>
            <Button icon="info" onClick={() => onDetails(selected.id)}>
              Details
            </Button>
            <Button variant="primary" icon="fleet" disabled={!editable} onClick={() => onSend(selected.id)}>
              Send ships
            </Button>
            <Button icon="repeat" disabled={!editable} onClick={() => onStanding(selected.id)}>
              Standing order
            </Button>
            <Button icon="combat" onClick={() => onCombat(selected.id)}>
              Combat calculator
            </Button>
          </div>
        </Sheet>
      )}
    </Panel>
  );
}
