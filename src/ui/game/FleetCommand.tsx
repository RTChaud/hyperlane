import { useState } from 'react';
import { cancelOrder, deleteStandingOrder, moveStandingOrder, standingForecast, standingGroup, updateStandingOrder } from '../../engine/fleets';
import type { PlayerView } from '../../engine/intel';
import type { Fleet, GameState } from '../../engine/types';
import { apply, toast } from '../controller';
import { num, pct, plural } from '../format';
import { Icon } from '../icons';
import { Button, confirmAction, Empty, IconButton, Panel, Segmented, Select } from '../components/common';

type Tab = 'transit' | 'pending' | 'standing';
type SortKey = 'arrival' | 'origin' | 'destination' | 'ships';

export function FleetCommand({
  game,
  view,
  tab,
  onTab,
  onClose,
  onShowFleet,
  onEditOrder,
  onEditStanding,
  onNewStanding,
}: {
  game: GameState;
  view: PlayerView;
  tab: Tab;
  onTab: (t: Tab) => void;
  onClose: () => void;
  onShowFleet: (f: Fleet) => void;
  onEditOrder: (orderId: string) => void;
  onEditStanding: (id: string) => void;
  onNewStanding: () => void;
}) {
  const me = view.viewerId as string;
  const [sort, setSort] = useState<SortKey>('arrival');
  const name = (id: string) => view.planets.find((p) => p.id === id)?.name ?? '?';
  const editable = view.phase === 'planning' && !view.committed;
  const mine = view.fleets.filter((f) => f.ownerId === me);
  const sorted = mine.slice().sort((a, b) => {
    switch (sort) {
      case 'origin':
        return name(a.originId).localeCompare(name(b.originId)) || a.arrivalTurn - b.arrivalTurn;
      case 'destination':
        return name(a.destinationId).localeCompare(name(b.destinationId)) || a.arrivalTurn - b.arrivalTurn;
      case 'ships':
        return b.ships - a.ships;
      default:
        return a.arrivalTurn - b.arrivalTurn || name(a.destinationId).localeCompare(name(b.destinationId));
    }
  });
  const groupKey = (f: Fleet) => `${f.destinationId}@${f.arrivalTurn}`;
  const groupCounts = new Map<string, number>();
  for (const f of mine) groupCounts.set(groupKey(f), (groupCounts.get(groupKey(f)) ?? 0) + 1);

  const purpose = (f: Fleet) => {
    const d = view.planets.find((p) => p.id === f.destinationId);
    if (!d) return { label: '?', cls: '' };
    if (d.ownerId === me) return { label: 'Reinforce', cls: 'chip-blue' };
    if (d.ownerId === null) return { label: 'Capture neutral', cls: 'chip-muted' };
    return { label: 'Attack enemy', cls: 'chip-danger' };
  };

  const standingOrigins = Array.from(new Set(view.standingOrders.map((s) => s.originId))).sort((a, b) => name(a).localeCompare(name(b)));

  return (
    <Panel title="Fleet Command" onClose={onClose}>
      <div className="panel-tabs">
        <Segmented
          value={tab}
          options={[
            { value: 'transit', label: `In Transit (${mine.length})` },
            { value: 'pending', label: `Pending (${view.pendingOrders.length})` },
            { value: 'standing', label: `Standing (${view.standingOrders.length})` },
          ]}
          onChange={onTab}
        />
      </div>

      {tab === 'transit' && (
        <>
          {mine.length > 0 && (
            <div className="list-tools">
              <Icon name="sort" size={16} />
              <Select
                value={sort}
                label="Sort fleets"
                options={[
                  { value: 'arrival', label: 'Arrival turn' },
                  { value: 'origin', label: 'Origin' },
                  { value: 'destination', label: 'Destination' },
                  { value: 'ships', label: 'Number of ships' },
                ]}
                onChange={setSort}
              />
            </div>
          )}
          {mine.length === 0 && <Empty icon="fleet" title="No fleets in transit" text="Fleets appear here after the turn in which you send them." />}
          {sorted.map((f) => {
            const progress = Math.min(1, (view.turn - f.departureTurn) / f.duration);
            const remaining = f.arrivalTurn - view.turn;
            const p = purpose(f);
            const group = groupCounts.get(groupKey(f)) ?? 1;
            return (
              <button key={f.id} type="button" className="fleet-card" onClick={() => onShowFleet(f)}>
                <div className="fleet-top">
                  <strong>
                    {name(f.originId)} <Icon name="arrowRight" size={14} /> {name(f.destinationId)}
                  </strong>
                  <span className={`chip ${p.cls}`}>{p.label}</span>
                </div>
                <div className="fleet-meta">
                  <span>{plural(f.ships, 'ship')}</span>
                  <span>Attack {pct(f.attack)}</span>
                  <span>
                    Turn {f.departureTurn} → {f.arrivalTurn}
                  </span>
                  <span>{remaining <= 0 ? 'Arriving' : `${plural(remaining, 'turn')} left`}</span>
                </div>
                <div className="progress">
                  <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
                </div>
                {group > 1 && (
                  <span className="group-note">
                    <Icon name="target" size={14} /> Combined arrival with {group - 1} other fleet{group > 2 ? 's' : ''}
                  </span>
                )}
              </button>
            );
          })}
        </>
      )}

      {tab === 'pending' && (
        <>
          {view.pendingOrders.length === 0 && <Empty icon="fleet" title="No pending orders" text="Orders you give this turn depart when the turn ends." />}
          {view.pendingOrders.map((o) => (
            <div key={o.id} className="order-card">
              <div>
                <strong>
                  {name(o.originId)} <Icon name="arrowRight" size={14} /> {name(o.destinationId)}
                </strong>
                <div className="fleet-meta">
                  <span>{plural(o.ships, 'ship')}</span>
                </div>
              </div>
              <div className="order-actions">
                <IconButton icon="edit" label="Edit order" disabled={!editable} onClick={() => onEditOrder(o.id)} />
                <IconButton
                  icon="trash"
                  label="Cancel order"
                  className="danger"
                  disabled={!editable}
                  onClick={() => {
                    if (apply(cancelOrder(game, me, o.id))) toast('Order cancelled. Ships released.');
                  }}
                />
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'standing' && (
        <>
          <Button icon="plus" disabled={!editable} onClick={onNewStanding}>
            New standing order
          </Button>
          {view.standingOrders.length === 0 && <Empty icon="repeat" title="No standing orders" text="Standing orders send ships automatically every turn." />}
          {standingOrigins.map((originId) => (
            <div key={originId} className="standing-group">
              <h4>From {name(originId)}</h4>
              {standingGroup(game, me, originId).map((s, i, arr) => {
                const f = standingForecast(game, s);
                return (
                  <div key={s.id} className={`order-card ${s.active ? '' : 'paused'}`}>
                    <span className="priority" title="Execution priority">
                      {i + 1}
                    </span>
                    <div className="grow">
                      <strong>
                        {num(s.ships)}/turn <Icon name="arrowRight" size={14} /> {name(s.destinationId)}
                      </strong>
                      <div className={`fleet-meta ${f.willRun ? '' : 'warn'}`}>
                        <span>{s.active ? (f.willRun ? `Next: end of turn ${view.turn}` : `Will skip: ${f.reason}`) : s.interruptedTurn ? `Interrupted on turn ${s.interruptedTurn}` : 'Paused'}</span>
                      </div>
                    </div>
                    <div className="order-actions">
                      <IconButton icon="chevronDown" className="flip" label="Move earlier" disabled={!editable || i === 0} onClick={() => apply(moveStandingOrder(game, me, s.id, -1))} />
                      <IconButton icon="chevronDown" label="Move later" disabled={!editable || i === arr.length - 1} onClick={() => apply(moveStandingOrder(game, me, s.id, 1))} />
                      <IconButton icon={s.active ? 'pause' : 'play'} label={s.active ? 'Pause' : 'Resume'} disabled={!editable} onClick={() => apply(updateStandingOrder(game, me, s.id, { active: !s.active }))} />
                      <IconButton icon="edit" label="Edit" disabled={!editable} onClick={() => onEditStanding(s.id)} />
                      <IconButton
                        icon="trash"
                        label="Delete"
                        className="danger"
                        disabled={!editable}
                        onClick={() =>
                          confirmAction({
                            title: 'Delete standing order?',
                            message: `${s.ships} ships per turn from ${name(s.originId)} to ${name(s.destinationId)}.`,
                            confirmLabel: 'Delete',
                            danger: true,
                            onConfirm: () => apply(deleteStandingOrder(game, me, s.id)),
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          {view.standingOrders.length > 0 && <p className="muted small">Orders from the same planet run in the numbered order, after your manual orders.</p>}
        </>
      )}
    </Panel>
  );
}
