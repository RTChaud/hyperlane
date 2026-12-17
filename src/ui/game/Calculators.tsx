import { useEffect, useState } from 'react';
import { analyseTwoSided } from '../../engine/combat';
import { distance, formatDistance, travelTime } from '../../engine/distance';
import { availableShips } from '../../engine/fleets';
import type { PlayerView } from '../../engine/intel';
import type { GameState } from '../../engine/types';
import { num, plural, prob, strength } from '../format';
import { Icon } from '../icons';
import { Button, IconButton, Segmented, Select, Sheet, Stat } from '../components/common';

type Slot = 'a' | 'b';

function options(view: PlayerView) {
  return view.planets
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ value: p.id, label: p.name }));
}

function SlotCard({ label, active, onActivate, children }: { label: string; active: boolean; onActivate: () => void; children: any }) {
  return (
    <div className={`slot ${active ? 'active' : ''}`} onClick={onActivate}>
      <small>
        {label}
        {active && <em>Tap map</em>}
      </small>
      {children}
    </div>
  );
}

// ------------------------------------------------------------ distance

export function DistanceSheet({
  view,
  a,
  b,
  active,
  onChange,
  onClose,
  onSend,
}: {
  view: PlayerView;
  a: string | null;
  b: string | null;
  active: Slot;
  onChange: (patch: { a?: string | null; b?: string | null; active?: Slot }) => void;
  onClose: () => void;
  onSend: (originId: string, destId: string) => void;
}) {
  const pa = a ? view.planets.find((p) => p.id === a) : null;
  const pb = b ? view.planets.find((p) => p.id === b) : null;
  const dist = pa && pb ? distance(pa, pb) : null;
  const turns = dist !== null ? travelTime(dist, view.rules.fleetSpeed) : null;
  const canSend = !!pa && !!pb && pa.ownerId === view.viewerId && !view.committed && view.phase === 'planning';
  return (
    <Sheet
      title="Distance"
      onClose={onClose}
      headerExtra={
        <>
          <IconButton icon="swap" label="Swap" onClick={() => onChange({ a: b, b: a })} disabled={!a && !b} />
          <IconButton icon="refresh" label="Clear" onClick={() => onChange({ a: null, b: null, active: 'a' })} />
        </>
      }
    >
      <div className="slots">
        <SlotCard label="Origin" active={active === 'a'} onActivate={() => onChange({ active: 'a' })}>
          <Select value={a ?? ''} placeholder="Choose planet" options={options(view)} onChange={(v) => onChange({ a: v, active: b ? 'a' : 'b' })} label="Origin" />
          {pa && (
            <span className="coords">
              {pa.x}, {pa.y}
            </span>
          )}
        </SlotCard>
        <SlotCard label="Destination" active={active === 'b'} onActivate={() => onChange({ active: 'b' })}>
          <Select value={b ?? ''} placeholder="Choose planet" options={options(view)} onChange={(v) => onChange({ b: v })} label="Destination" />
          {pb && (
            <span className="coords">
              {pb.x}, {pb.y}
            </span>
          )}
        </SlotCard>
      </div>
      <div className="stat-grid four compact">
        <Stat label="Distance" value={dist !== null ? formatDistance(dist) : '—'} tone="accent" />
        <Stat label="Speed" value={view.rules.fleetSpeed} />
        <Stat label="Travel" value={turns !== null ? plural(turns, 'turn') : '—'} />
        <Stat label="Arrival" value={turns !== null ? `Turn ${view.turn + turns}` : '—'} />
      </div>
      {canSend && (
        <Button variant="primary" icon="fleet" className="wide" onClick={() => onSend(pa!.id, pb!.id)}>
          Send fleet from {pa!.name}
        </Button>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------ combat

type Source = 'confirmed' | 'historical' | 'assumed' | 'forecast' | 'empty';
interface Field {
  value: number | null;
  src: Source;
}
const empty = (): Field => ({ value: null, src: 'empty' });

const SRC_LABEL: Record<Source, string> = { confirmed: 'Confirmed', historical: 'Historical', assumed: 'Assumed', forecast: 'Forecast', empty: 'Unknown' };

function NumberField({ label, field, onChange, suffix }: { label: string; field: Field; onChange: (v: number | null) => void; suffix?: string }) {
  const [text, setText] = useState(field.value === null ? '' : String(field.value));
  useEffect(() => setText(field.value === null ? '' : String(field.value)), [field.value]);
  return (
    <label className={`calc-field src-${field.src}`}>
      <span className="calc-label">
        {label}
        <em>{SRC_LABEL[field.src]}</em>
      </span>
      <span className="calc-input">
        <input
          inputMode="numeric"
          placeholder="Enter"
          value={text}
          onChange={(e: any) => {
            const t = e.target.value.replace(/[^0-9]/g, '');
            setText(t);
            onChange(t === '' ? null : parseInt(t, 10));
          }}
        />
        {suffix && <i>{suffix}</i>}
      </span>
    </label>
  );
}

function CombatResult({ attShips, att, defShips, def }: { attShips: number | null; att: number | null; defShips: number | null; def: number | null }) {
  if (attShips === null || att === null || defShips === null || def === null) {
    return <p className="muted small calc-hint">Enter every value to see the odds. Unknown values are never assumed.</p>;
  }
  if (att <= 0 || def <= 0) return <p className="field-error">Scores must be above zero.</p>;
  const r = analyseTwoSided(attShips, att, defShips, def);
  const favLabel = r.favourite === 'attacker' ? 'Attacker' : r.favourite === 'defender' ? 'Defender' : r.favourite === 'even' ? 'Even' : '—';
  return (
    <div className="calc-result">
      <div className="odds-bar" aria-hidden="true">
        <span className="odds-att" style={{ width: `${r.attackerWinProbability * 100}%` }} />
      </div>
      <div className="stat-grid four compact">
        <Stat label="Attack str." value={strength(r.attackStrength)} />
        <Stat label="Defence str." value={strength(r.defenceStrength)} />
        <Stat label="Favourite" value={favLabel} tone="accent" />
        <Stat label="Min. ships" value={Number.isFinite(r.minShipsToBeFavourite) ? num(r.minShipsToBeFavourite) : '—'} hint="To be favourite" />
        <Stat label="Attacker wins" value={prob(r.attackerWinProbability)} tone="good" />
        <Stat label="Defender wins" value={prob(r.defenderWinProbability)} tone="bad" />
        <Stat label="Survivors" value={num(r.survivorsIfFavouriteWins)} hint="If favourite wins" />
        <Stat label="Survivors" value={num(r.survivorsIfUpset)} hint="If upset" />
      </div>
    </div>
  );
}

export function CombatSheet({
  game,
  view,
  mode,
  a,
  b,
  active,
  onChange,
  onClose,
  onSend,
}: {
  game: GameState;
  view: PlayerView;
  mode: 'manual' | 'planets';
  a: string | null;
  b: string | null;
  active: Slot;
  onChange: (patch: { mode?: 'manual' | 'planets'; a?: string | null; b?: string | null; active?: Slot }) => void;
  onClose: () => void;
  onSend: (originId: string, destId: string, ships: number) => void;
}) {
  const me = view.viewerId;
  // Manual mode
  const [m, setM] = useState({ attShips: 100 as number | null, att: 70 as number | null, defShips: 80 as number | null, def: 75 as number | null });

  // Planet mode
  const pa = a ? view.planets.find((p) => p.id === a) : null;
  const pb = b ? view.planets.find((p) => p.id === b) : null;
  const [attShips, setAttShips] = useState<Field>(empty());
  const [att, setAtt] = useState<Field>(empty());
  const [defShips, setDefShips] = useState<Field>(empty());
  const [def, setDef] = useState<Field>(empty());
  const [forecast, setForecast] = useState(false);
  const [sinceObs, setSinceObs] = useState(true);
  const [assumedProd, setAssumedProd] = useState<number | null>(null);

  useEffect(() => {
    if (!pa) {
      setAttShips(empty());
      setAtt(empty());
      return;
    }
    if (me && pa.ownerId === me) setAttShips({ value: availableShips(game, pa.id, me), src: 'confirmed' });
    else if (pa.ships !== null) setAttShips({ value: pa.ships, src: 'confirmed' });
    else if (pa.lastShips !== null) setAttShips({ value: pa.lastShips, src: 'historical' });
    else setAttShips(empty());
    setAtt(pa.attack !== null ? { value: pa.attack, src: 'confirmed' } : empty());
  }, [a, game.revision]);

  useEffect(() => {
    if (!pb) {
      setDefShips(empty());
      setDef(empty());
      return;
    }
    if (pb.ships !== null) setDefShips({ value: pb.ships, src: 'confirmed' });
    else if (pb.lastShips !== null) setDefShips({ value: pb.lastShips, src: 'historical' });
    else setDefShips(empty());
    setDef(pb.defence !== null ? { value: pb.defence, src: 'confirmed' } : empty());
    setAssumedProd(null);
  }, [b, game.revision]);

  const turns = pa && pb && pa.id !== pb.id ? travelTime(distance(pa, pb), view.rules.fleetSpeed) : null;
  const prodKnown = pb?.production ?? null;
  const prodValue = pb && pb.ownerId === null ? 0 : prodKnown ?? assumedProd;
  const histTurns = pb && defShips.src === 'historical' && pb.lastObservedTurn !== null ? Math.max(0, view.turn - pb.lastObservedTurn) : 0;
  let forecastShips: number | null = null;
  if (forecast && defShips.value !== null && turns !== null && prodValue !== null) {
    const phases = turns + (sinceObs ? histTurns : 0);
    forecastShips = defShips.value + prodValue * phases;
  }
  const effDefShips = forecast ? forecastShips : defShips.value;
  const canSend = !!pa && !!pb && pa.id !== pb.id && !!me && pa.ownerId === me && !view.committed && view.phase === 'planning';
  const minShips = effDefShips !== null && def.value && att.value ? analyseTwoSided(0, att.value, effDefShips, def.value).minShipsToBeFavourite : null;

  return (
    <Sheet
      title="Combat"
      onClose={onClose}
      tall
      headerExtra={
        <Segmented
          small
          value={mode}
          options={[
            { value: 'planets', label: 'Planets' },
            { value: 'manual', label: 'Manual' },
          ]}
          onChange={(v) => onChange({ mode: v })}
        />
      }
    >
      {mode === 'manual' ? (
        <>
          <div className="calc-grid">
            <NumberField label="Attacking ships" field={{ value: m.attShips, src: 'assumed' }} onChange={(v) => setM({ ...m, attShips: v })} />
            <NumberField label="Attack score" suffix="%" field={{ value: m.att, src: 'assumed' }} onChange={(v) => setM({ ...m, att: v })} />
            <NumberField label="Defending ships" field={{ value: m.defShips, src: 'assumed' }} onChange={(v) => setM({ ...m, defShips: v })} />
            <NumberField label="Defence score" suffix="%" field={{ value: m.def, src: 'assumed' }} onChange={(v) => setM({ ...m, def: v })} />
          </div>
          <CombatResult attShips={m.attShips} att={m.att} defShips={m.defShips} def={m.def} />
        </>
      ) : (
        <>
          <div className="slots">
            <SlotCard label="Attacking planet" active={active === 'a'} onActivate={() => onChange({ active: 'a' })}>
              <Select value={a ?? ''} placeholder="Choose planet" options={options(view)} onChange={(v) => onChange({ a: v, active: b ? 'a' : 'b' })} label="Attacking planet" />
            </SlotCard>
            <SlotCard label="Defending planet" active={active === 'b'} onActivate={() => onChange({ active: 'b' })}>
              <Select value={b ?? ''} placeholder="Choose planet" options={options(view)} onChange={(v) => onChange({ b: v })} label="Defending planet" />
            </SlotCard>
          </div>
          <div className="calc-grid">
            <NumberField label="Attacking ships" field={attShips} onChange={(v) => setAttShips({ value: v, src: v === null ? 'empty' : 'assumed' })} />
            <NumberField label="Attack score" suffix="%" field={att} onChange={(v) => setAtt({ value: v, src: v === null ? 'empty' : 'assumed' })} />
            <NumberField label="Defending ships" field={defShips} onChange={(v) => setDefShips({ value: v, src: v === null ? 'empty' : 'assumed' })} />
            <NumberField label="Defence score" suffix="%" field={def} onChange={(v) => setDef({ value: v, src: v === null ? 'empty' : 'assumed' })} />
          </div>
          {defShips.src === 'historical' && pb?.lastObservedTurn !== null && pb && (
            <p className="muted small">
              <Icon name="history" size={14} /> Defending ships last observed on turn {pb.lastObservedTurn}.
            </p>
          )}
          <label className="row toggle-row compact">
            <span className="row-label">
              Forecast production until arrival
              <small>{turns !== null ? `${plural(turns, 'production phase')} before arrival` : 'Choose both planets'}</small>
            </span>
            <input type="checkbox" role="switch" checked={forecast} onChange={(e: any) => setForecast(e.target.checked)} />
            <span className="switch" aria-hidden="true" />
          </label>
          {forecast && (
            <div className="forecast-box">
              {pb && pb.ownerId === null && <p className="small">Neutral planets do not produce ships.</p>}
              {pb && pb.ownerId !== null && prodKnown === null && (
                <NumberField label="Assumed production" field={{ value: assumedProd, src: assumedProd === null ? 'empty' : 'assumed' }} onChange={setAssumedProd} />
              )}
              {pb && pb.ownerId !== null && prodKnown !== null && <p className="small">Production: {prodKnown} per turn</p>}
              {histTurns > 0 && pb?.ownerId !== null && (
                <label className="check-line">
                  <input type="checkbox" checked={sinceObs} onChange={(e: any) => setSinceObs(e.target.checked)} />
                  Assume production since turn {pb?.lastObservedTurn} ({plural(histTurns, 'turn')})
                </label>
              )}
              <div className="stat-grid two compact">
                <Stat label="Additional production" value={forecastShips !== null && defShips.value !== null ? num(forecastShips - defShips.value) : '—'} tone="assumed" />
                <Stat label="Defenders on arrival" value={num(forecastShips)} tone="assumed" hint="Forecast" />
              </div>
              <p className="muted small">Estimates exclude unknown fleet movements, battles and ownership changes.</p>
            </div>
          )}
          <CombatResult attShips={attShips.value} att={att.value} defShips={effDefShips} def={def.value} />
          {canSend && (
            <Button
              variant="primary"
              icon="fleet"
              className="wide"
              onClick={() => {
                const avail = availableShips(game, pa!.id, me!);
                const want = minShips !== null && Number.isFinite(minShips) ? minShips : Math.ceil(avail / 2);
                onSend(pa!.id, pb!.id, Math.max(1, Math.min(avail, want)));
              }}
            >
              Send fleet from {pa!.name}
            </Button>
          )}
        </>
      )}
      <p className="muted small">The stronger side wins 95% of battles. Survivors are calculated from the remaining strength.</p>
    </Sheet>
  );
}
