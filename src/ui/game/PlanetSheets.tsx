import { useEffect, useState } from 'react';
import { distance, formatDistance, travelTime } from '../../engine/distance';
import { availableShips, createStandingOrder, issueOrder, reservedShips, standingForecast, updateOrder, updateStandingOrder, cancelOrder } from '../../engine/fleets';
import type { PlayerView, PlanetView } from '../../engine/intel';
import type { GameState, PlayerId } from '../../engine/types';
import { apply, toast } from '../controller';
import { num, pct, plural } from '../format';
import { Icon } from '../icons';
import { Button, PlayerLogo, Select, Sheet, Stat, Stepper } from '../components/common';
import { play } from '../sound';

export function ownerLabel(view: PlayerView, ownerId: PlayerId | null) {
  if (!ownerId) return { name: 'Neutral', color: null as null | string };
  const p = view.players.find((x) => x.id === ownerId);
  return { name: p?.name ?? 'Unknown', color: p?.color ?? null };
}

export function ShipsValue({ planet, turn }: { planet: PlanetView; turn: number }) {
  if (planet.ships !== null) return <>{num(planet.ships)}</>;
  if (planet.lastShips !== null)
    return (
      <span className="hist">
        {num(planet.lastShips)}
        <small>Last observed: Turn {planet.lastObservedTurn ?? '?'}{planet.lastObservedTurn !== null && turn - planet.lastObservedTurn > 0 ? ` (${turn - planet.lastObservedTurn} ago)` : ''}</small>
      </span>
    );
  return <span className="unknown">?</span>;
}

function planetOptions(view: PlayerView, excludeId: string | null, fromId: string | null) {
  const from = fromId ? view.planets.find((p) => p.id === fromId) : null;
  return view.planets
    .filter((p) => p.id !== excludeId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ value: p.id, label: from ? `${p.name}  ·  ${formatDistance(distance(from, p))}` : p.name }));
}

// ------------------------------------------------------------ planet information

export function PlanetSheet({
  game,
  view,
  planetId,
  onClose,
  onSend,
  onStanding,
  onDistance,
  onCombat,
}: {
  game: GameState;
  view: PlayerView;
  planetId: string;
  onClose: () => void;
  onSend: () => void;
  onStanding: () => void;
  onDistance: () => void;
  onCombat: () => void;
}) {
  const p = view.planets.find((x) => x.id === planetId);
  if (!p) return null;
  const me = view.viewerId;
  const mine = !!me && p.ownerId === me && !view.committed && view.phase === 'planning';
  const owner = ownerLabel(view, p.ownerId);
  const reserved = me && p.ownerId === me ? reservedShips(game, p.id, me) : 0;
  const incoming = view.fleets.filter((f) => f.destinationId === p.id && f.ownerId === me).reduce((s, f) => s + f.ships, 0);
  const standing = view.standingOrders.filter((s) => s.originId === p.id);
  const pending = view.pendingOrders.filter((o) => o.originId === p.id);
  return (
    <Sheet
      title={p.name}
      onClose={onClose}
      subtitle={
        <span className="owner-line">
          <PlayerLogo name={owner.name} color={owner.color} size={18} />
          {owner.name}
          <span className="muted">
            · {p.x}, {p.y}
          </span>
          {p.isStart && <span className="chip chip-muted">Home</span>}
        </span>
      }
    >
      <div className="stat-grid four">
        <Stat label="Ships" value={<ShipsValue planet={p} turn={view.turn} />} tone={p.ships === null && p.lastShips !== null ? 'hist' : undefined} />
        <Stat label="Prod." value={p.production === null ? '?' : `${p.production}/turn`} />
        <Stat label="Attack" value={pct(p.attack)} />
        <Stat label="Defence" value={pct(p.defence)} />
      </div>
      {me && p.ownerId === me && (
        <div className="stat-grid three">
          <Stat label="Available" value={num(p.ships !== null ? p.ships - reserved : null)} tone="accent" />
          <Stat label="Reserved" value={num(reserved)} />
          <Stat label="Incoming" value={num(incoming)} />
        </div>
      )}
      {p.knowledge === 'unexplored' && <p className="muted small">Unexplored. Attack it, even with a single ship, to reveal its production and scores.</p>}
      {(pending.length > 0 || standing.length > 0) && (
        <div className="mini-list">
          {pending.map((o) => (
            <div key={o.id} className="mini-item">
              <Icon name="fleet" size={16} />
              <span>
                {plural(o.ships, 'ship')} to {view.planets.find((x) => x.id === o.destinationId)?.name}
              </span>
              <span className="chip chip-accent">Pending</span>
            </div>
          ))}
          {standing.map((s) => (
            <div key={s.id} className="mini-item">
              <Icon name="repeat" size={16} />
              <span>
                {s.ships}/turn to {view.planets.find((x) => x.id === s.destinationId)?.name}
              </span>
              <span className={`chip ${s.active ? 'chip-blue' : 'chip-muted'}`}>{s.active ? 'Standing' : 'Paused'}</span>
            </div>
          ))}
        </div>
      )}
      <div className="action-grid">
        <Button variant="primary" icon="fleet" disabled={!mine} onClick={onSend}>
          Send Fleet
        </Button>
        <Button icon="ruler" onClick={onDistance}>
          Distance
        </Button>
        <Button icon="combat" onClick={onCombat}>
          Combat
        </Button>
        <Button icon="repeat" disabled={!mine} onClick={onStanding}>
          Standing Order
        </Button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------ send fleet

export function FleetOrderSheet({
  game,
  view,
  originId,
  destId,
  ships,
  editOrderId,
  onChange,
  onClose,
  onDone,
}: {
  game: GameState;
  view: PlayerView;
  originId: string;
  destId: string | null;
  ships: number;
  editOrderId?: string;
  onChange: (patch: { destId?: string | null; ships?: number }) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const me = view.viewerId as string;
  const origin = view.planets.find((p) => p.id === originId);
  const dest = destId ? view.planets.find((p) => p.id === destId) : null;
  if (!origin) return null;
  const available = availableShips(game, originId, me, editOrderId);
  const dist = dest ? distance(origin, dest) : null;
  const turns = dist !== null ? travelTime(dist, view.rules.fleetSpeed) : null;
  const valid = !!dest && ships >= 1 && ships <= available && Number.isInteger(ships);
  const setPct = (f: number) => onChange({ ships: Math.max(available > 0 ? 1 : 0, Math.floor(available * f)) });
  const destOwner = dest ? ownerLabel(view, dest.ownerId) : null;
  const purpose = !dest ? null : dest.ownerId === me ? 'Reinforce' : dest.ownerId ? 'Attack' : 'Capture';

  const confirm = () => {
    if (!dest) return;
    const r = editOrderId ? updateOrder(game, me, editOrderId, { destinationId: dest.id, ships }) : issueOrder(game, me, originId, dest.id, ships);
    if (apply(r)) {
      play('order');
      toast(`${editOrderId ? 'Order updated' : 'Order placed'}: ${plural(ships, 'ship')} to ${dest.name}, arriving turn ${view.turn + (turns ?? 1)}`, 'success');
      onDone();
    }
  };

  return (
    <Sheet
      title={editOrderId ? 'Edit Order' : 'Send Fleet'}
      onClose={onClose}
      subtitle={!dest ? 'Tap a destination on the galaxy or choose it below' : `${purpose} ${dest.name}`}
      footer={
        <div className="foot-row">
          {editOrderId && (
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                if (apply(cancelOrder(game, me, editOrderId))) {
                  toast('Order cancelled. Ships released.');
                  onDone();
                }
              }}
            >
              Cancel order
            </Button>
          )}
          <Button variant="primary" icon="check" className="grow" disabled={!valid} onClick={confirm}>
            {valid ? `${editOrderId ? 'Update' : 'Confirm'}: send ${ships}` : 'Confirm order'}
          </Button>
        </div>
      }
    >
      <div className="route-row">
        <div className="route-end">
          <small>From</small>
          <strong>{origin.name}</strong>
        </div>
        <Icon name="arrowRight" size={20} />
        <div className="route-end grow">
          <small>To</small>
          <Select value={destId ?? ''} placeholder="Choose destination" options={planetOptions(view, originId, originId)} onChange={(v) => onChange({ destId: v })} label="Destination" />
        </div>
      </div>
      <div className="stat-grid four compact">
        <Stat label="Available" value={num(available)} tone="accent" />
        <Stat label="Left" value={num(Math.max(0, available - ships))} />
        <Stat label="Attack" value={pct(origin.attack)} />
        <Stat label="Distance" value={dist !== null ? formatDistance(dist) : '—'} />
        <Stat label="Travel" value={turns !== null ? plural(turns, 'turn') : '—'} />
        <Stat label="Departs" value={`Turn ${view.turn}`} />
        <Stat label="Arrives" value={turns !== null ? `Turn ${view.turn + turns}` : '—'} />
        <Stat label="Target" value={destOwner ? destOwner.name : '—'} />
      </div>
      <div className="ships-input">
        <label className="field inline">
          <span>Ships</span>
          <Stepper label="Ships to send" value={Math.min(ships, Math.max(available, 1))} min={available > 0 ? 1 : 0} max={Math.max(available, 1)} onChange={(v) => onChange({ ships: v })} />
        </label>
        <input
          type="range"
          className="slider"
          min={available > 0 ? 1 : 0}
          max={Math.max(1, available)}
          value={Math.min(ships, available)}
          onChange={(e: any) => onChange({ ships: parseInt(e.target.value, 10) })}
          aria-label="Ships slider"
          disabled={available <= 1}
        />
        <div className="pct-row">
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <button key={f} type="button" className="chip-btn" disabled={available === 0} onClick={() => setPct(f)}>
              {f * 100}%
            </button>
          ))}
        </div>
      </div>
      {available === 0 && <p className="field-error">No unreserved ships on {origin.name}.</p>}
    </Sheet>
  );
}

// ------------------------------------------------------------ standing order

export function StandingOrderSheet({
  game,
  view,
  originId,
  destId,
  ships,
  editId,
  onChange,
  onClose,
  onDone,
}: {
  game: GameState;
  view: PlayerView;
  originId: string | null;
  destId: string | null;
  ships: number;
  editId?: string;
  onChange: (patch: { originId?: string | null; destId?: string | null; ships?: number }) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const me = view.viewerId as string;
  const owned = view.planets.filter((p) => p.ownerId === me).sort((a, b) => a.name.localeCompare(b.name));
  const origin = originId ? view.planets.find((p) => p.id === originId) : null;
  const dest = destId ? view.planets.find((p) => p.id === destId) : null;
  const editing = editId ? game.standingOrders.find((s) => s.id === editId) : null;
  const duplicate = !editId && origin && dest ? game.standingOrders.find((s) => s.ownerId === me && s.originId === origin.id && s.destinationId === dest.id) : null;
  const turns = origin && dest ? travelTime(distance(origin, dest), view.rules.fleetSpeed) : null;
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) return setPreview(null);
    const f = standingForecast(game, editing);
    setPreview(f.willRun ? `Next execution: end of turn ${view.turn}` : `Next execution skipped: ${f.reason}`);
  }, [game, editId]);

  const save = () => {
    if (!origin || !dest) return;
    const r = editId ? updateStandingOrder(game, me, editId, { destinationId: dest.id, ships }) : createStandingOrder(game, me, origin.id, dest.id, ships);
    if (apply(r)) {
      play('order');
      toast(editId ? 'Standing order updated.' : `Standing order created: ${ships} ships per turn to ${dest.name}.`, 'success');
      onDone();
    }
  };

  return (
    <Sheet
      title={editId ? 'Edit Standing Order' : 'Standing Order'}
      subtitle="Sends ships automatically at the end of every turn"
      onClose={onClose}
      footer={
        <Button variant="primary" icon="check" className="wide" disabled={!origin || !dest || !!duplicate || ships < 1} onClick={save}>
          {editId ? 'Save changes' : 'Create standing order'}
        </Button>
      }
    >
      <div className="route-row">
        <div className="route-end grow">
          <small>From</small>
          {editId ? (
            <strong>{origin?.name}</strong>
          ) : (
            <Select value={originId ?? ''} placeholder="Your planet" options={owned.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => onChange({ originId: v })} label="Origin" />
          )}
        </div>
        <Icon name="arrowRight" size={20} />
        <div className="route-end grow">
          <small>To</small>
          <Select value={destId ?? ''} placeholder="Destination" options={planetOptions(view, originId, originId)} onChange={(v) => onChange({ destId: v })} label="Destination" />
        </div>
      </div>
      <label className="field inline">
        <span>Ships per turn</span>
        <Stepper label="Ships per turn" value={ships} min={1} max={9999} onChange={(v) => onChange({ ships: v })} />
      </label>
      <div className="stat-grid three compact">
        <Stat label="Travel" value={turns !== null ? plural(turns, 'turn') : '—'} />
        <Stat label="Target now" value={dest ? (dest.ownerId === me ? 'Reinforce' : dest.ownerId ? 'Attack' : 'Capture') : '—'} />
        <Stat label="Available" value={origin ? num(availableShips(game, origin.id, me)) : '—'} />
      </div>
      {duplicate && <p className="field-error">A standing order for this route already exists. Edit it in Fleet Command.</p>}
      {preview && <p className="muted small">{preview}</p>}
      <p className="muted small">Manual orders are sent first. If too few ships remain, the order is skipped for that turn, never sent partially.</p>
    </Sheet>
  );
}
