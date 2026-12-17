/**
 * Local AI opponents. Decisions are made exclusively from a restricted
 * PlayerView (the same knowledge a human player has) plus the AI's own memory.
 */
import {
  AI_TUNING,
  STARTING_PLANET,
  UNKNOWN_ATTACK_ASSUMPTION,
  UNKNOWN_DEFENCE_ASSUMPTION,
  UNKNOWN_PRODUCTION_ASSUMPTION,
  type AiTuning,
} from '../config';
import { distance, travelTime } from '../distance';
import type { PlanetView, PlayerView } from '../intel';
import { Rng, type RngState } from '../rng';
import type { AiMemory, AiPlan, Difficulty, PlanetId } from '../types';

export interface AiOrder {
  originId: PlanetId;
  destinationId: PlanetId;
  ships: number;
}

export interface AiDecision {
  orders: AiOrder[];
  memory: AiMemory;
  rng: RngState;
}

interface Candidate {
  origin: PlanetView;
  target: PlanetView;
  need: number;
  needPower: number;
  turns: number;
  score: number;
  value: number;
}

export function emptyMemory(): AiMemory {
  return { plans: [], lastScoutTurn: 0 };
}

export function decideTurn(view: PlayerView, difficulty: Difficulty, memoryIn: AiMemory | undefined, rngState: RngState): AiDecision {
  const T: AiTuning = AI_TUNING[difficulty];
  const rng = new Rng(rngState);
  const me = view.viewerId;
  const memory: AiMemory = memoryIn ? { plans: memoryIn.plans.map((p) => ({ ...p })), lastScoutTurn: memoryIn.lastScoutTurn } : emptyMemory();
  const orders: AiOrder[] = [];
  const done = () => ({ orders, memory, rng: rng.state() });
  if (!me) return done();

  const turn = view.turn;
  const speed = view.rules.fleetSpeed;
  const byId = new Map(view.planets.map((p) => [p.id, p]));
  const mine = view.planets.filter((p) => p.ownerId === me);
  if (mine.length === 0) {
    memory.plans = [];
    return done();
  }
  const others = view.planets.filter((p) => p.ownerId !== me);
  const enemies = others.filter((p) => p.ownerId !== null);

  const travel = (a: PlanetView, b: PlanetView) => travelTime(distance(a, b), speed);
  const avail = new Map<PlanetId, number>(mine.map((p) => [p.id, p.ships as number]));

  // ------------------------------------------------------------ estimates
  const defenceOf = (p: PlanetView) => p.defence ?? (p.isStart ? STARTING_PLANET.defence : UNKNOWN_DEFENCE_ASSUMPTION);
  const attackOf = (p: PlanetView) => p.attack ?? (p.isStart ? STARTING_PLANET.attack : UNKNOWN_ATTACK_ASSUMPTION);
  const productionOf = (p: PlanetView) => p.production ?? (p.isStart ? STARTING_PLANET.production : UNKNOWN_PRODUCTION_ASSUMPTION);
  const shipsNow = (p: PlanetView): number => {
    if (p.ships !== null) return p.ships;
    if (p.lastShips !== null && p.lastObservedTurn !== null) {
      const since = Math.max(0, turn - p.lastObservedTurn);
      return p.lastShips + (p.ownerId && T.forecast ? productionOf(p) * since : 0);
    }
    if (p.ownerId === null) return T.unknownNeutralShips;
    // Unseen enemy planet: assume part of its production has been kept as garrison.
    const base = p.isStart ? STARTING_PLANET.ships : 15;
    return Math.round(Math.min(3000, base + productionOf(p) * Math.max(0, turn - 1) * 0.45));
  };
  const shipsAt = (p: PlanetView, turns: number) => shipsNow(p) + (p.ownerId && T.forecast ? productionOf(p) * turns : 0);

  // My fleets already heading to each destination.
  const incoming = new Map<PlanetId, { power: number; ships: number; arrival: number }[]>();
  for (const f of view.fleets) {
    if (f.ownerId !== me) continue;
    const list = incoming.get(f.destinationId) ?? [];
    list.push({ power: f.ships * f.attack, ships: f.ships, arrival: f.arrivalTurn });
    incoming.set(f.destinationId, list);
  }
  const incomingPower = (id: PlanetId, byTurn: number) =>
    (incoming.get(id) ?? []).filter((x) => x.arrival <= byTurn).reduce((s, x) => s + x.power, 0);

  // Visible hostile fleets (only without fog of war).
  const hostileFleetPower = (id: PlanetId, within: number) =>
    view.fleets
      .filter((f) => f.ownerId !== me && f.destinationId === id && f.arrivalTurn - turn <= within)
      .reduce((s, f) => s + f.ships * f.attack, 0);

  // ------------------------------------------------------------ threat and reserves
  const nearestEnemyTurns = new Map<PlanetId, number>();
  const threat = new Map<PlanetId, number>();
  for (const p of mine) {
    let strongest = 0;
    let rest = 0;
    let nearest = Infinity;
    for (const e of enemies) {
      const turns = travel(e, p);
      nearest = Math.min(nearest, turns);
      const w = turns <= 2 ? 0.7 : turns <= 4 ? 0.45 : turns <= 7 ? 0.2 : 0.05;
      const power = ((shipsNow(e) * attackOf(e)) / 100) * w;
      if (power > strongest) {
        rest += strongest;
        strongest = power;
      } else rest += power;
    }
    // The most dangerous single neighbour, plus a share of the others.
    const t = strongest + rest * 0.2 + hostileFleetPower(p.id, 3) / 100;
    threat.set(p.id, t);
    nearestEnemyTurns.set(p.id, nearest);
  }
  const reserveOf = (p: PlanetView) => {
    const ships = p.ships as number;
    const base = Math.ceil(ships * T.reserveFraction);
    const byThreat = Math.ceil(((threat.get(p.id) as number) * 100) / defenceOf(p) * T.threatReserveFactor);
    const rear = T.rearToFront && (nearestEnemyTurns.get(p.id) as number) > 6;
    const cap = mine.length === 1 ? ships : Math.ceil(ships * T.maxReserveFraction);
    return Math.min(ships, rear ? base : Math.max(base, Math.min(byThreat, cap)));
  };
  const surplus = new Map<PlanetId, number>(mine.map((p) => [p.id, Math.max(0, (p.ships as number) - reserveOf(p))]));

  // Internal transfers never flow both ways in one turn.
  const senders = new Set<PlanetId>();
  const receivers = new Set<PlanetId>();
  const send = (origin: PlanetView, target: PlanetView, ships: number) => {
    const a = avail.get(origin.id) as number;
    const n = Math.min(a, Math.floor(ships));
    if (n <= 0 || origin.id === target.id) return 0;
    if (target.ownerId === me) {
      if (senders.has(target.id) || receivers.has(origin.id)) return 0;
      senders.add(origin.id);
      receivers.add(target.id);
    }
    orders.push({ originId: origin.id, destinationId: target.id, ships: n });
    avail.set(origin.id, a - n);
    surplus.set(origin.id, Math.max(0, (surplus.get(origin.id) as number) - n));
    const list = incoming.get(target.id) ?? [];
    list.push({ power: n * attackOf(origin), ships: n, arrival: turn + travel(origin, target) });
    incoming.set(target.id, list);
    return n;
  };

  // ------------------------------------------------------------ coordinated plans (Hard)
  const plannedTargets = new Set<PlanetId>();
  memory.plans = memory.plans.filter((plan) => {
    const origin = byId.get(plan.originId);
    const target = byId.get(plan.targetId);
    return !!origin && !!target && origin.ownerId === me && target.ownerId !== me && plan.launchTurn >= turn;
  });
  const keep: AiPlan[] = [];
  for (const plan of memory.plans.sort((a, b) => a.launchTurn - b.launchTurn)) {
    const origin = byId.get(plan.originId) as PlanetView;
    const target = byId.get(plan.targetId) as PlanetView;
    if (plan.launchTurn === turn) {
      if ((avail.get(origin.id) as number) >= plan.ships) send(origin, target, plan.ships);
      continue;
    }
    keep.push(plan);
    plannedTargets.add(plan.targetId);
    surplus.set(origin.id, Math.max(0, (surplus.get(origin.id) as number) - plan.ships));
  }
  memory.plans = keep;

  // ------------------------------------------------------------ defence first
  if (T.reinforce) {
    const needy = mine
      .map((p) => ({ p, deficit: Math.ceil(((threat.get(p.id) as number) * 100) / defenceOf(p) * 0.9) - (p.ships as number) - incomingShips(p.id) }))
      .filter((x) => x.deficit > 0 && productionOf(x.p) >= 4)
      .sort((a, b) => productionOf(b.p) - productionOf(a.p));
    for (const { p, deficit } of needy.slice(0, 2)) {
      let left = deficit;
      const helpers = mine.filter((h) => h.id !== p.id && (surplus.get(h.id) as number) > 0).sort((a, b) => travel(a, p) - travel(b, p));
      for (const h of helpers) {
        if (left <= 0 || travel(h, p) > 4) break;
        const n = Math.min(left, Math.floor((surplus.get(h.id) as number) * 0.6));
        if (n > 0) left -= send(h, p, n);
      }
    }
  }
  function incomingShips(id: PlanetId) {
    return (incoming.get(id) ?? []).reduce((s, x) => s + x.ships, 0);
  }

  // ------------------------------------------------------------ expansion and attacks
  const allowEnemyAttacks = rng.next() < T.enemyAttackChance;
  const planetCounts = new Map<string, number>();
  for (const p of view.planets) if (p.ownerId) planetCounts.set(p.ownerId, (planetCounts.get(p.ownerId) ?? 0) + 1);
  const leaderCount = Math.max(0, ...Array.from(planetCounts.entries()).filter(([id]) => id !== me).map(([, c]) => c));

  const valueOf = (t: PlanetView, turns: number) => {
    const prod = productionOf(t);
    let v = prod * Math.max(1, T.horizon - turns);
    if (t.ownerId) {
      v += prod * T.horizon * 0.4; // denying production to a rival
      const count = planetCounts.get(t.ownerId) ?? 0;
      if (count <= 2 && difficulty !== 'easy') v *= 1.6; // finish off weak empires
      if (difficulty === 'hard' && count === leaderCount && count > mine.length) v *= 1.2;
    }
    if (t.knowledge === 'unexplored') v *= 0.85;
    return v;
  };

  const candidates: Candidate[] = [];
  for (const target of others) {
    if (target.ownerId && !allowEnemyAttacks) continue;
    if (plannedTargets.has(target.id)) continue;
    for (const origin of mine) {
      if ((surplus.get(origin.id) as number) <= 0) continue;
      const turns = travel(origin, target);
      const def = shipsAt(target, turns) * defenceOf(target);
      const already = difficulty === 'easy' ? 0 : incomingPower(target.id, turn + turns);
      const stale = target.ships === null && (target.lastObservedTurn === null || turn - target.lastObservedTurn > 8) && target.ownerId !== null;
      const needPower = def * (stale ? T.attackMargin + 0.2 : T.attackMargin) - already;
      if (needPower <= 0) continue;
      const need = Math.max(1, Math.floor(needPower / attackOf(origin)) + 1);
      const value = valueOf(target, turns);
      let score =
        difficulty === 'easy'
          ? (target.ownerId ? 0.6 : 1) * (10 / (turns + 1)) / Math.max(1, need / 20)
          : difficulty === 'hard'
            ? (value - need * 0.6) / (need + 2 * turns + 4)
            : value / (need + 3 * turns);
      score *= 1 + (rng.next() - 0.5) * 2 * T.randomness;
      candidates.push({ origin, target, need, needPower, turns, score, value });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const assigned = new Set<PlanetId>();
  let newTargets = 0;
  for (const c of candidates) {
    if (newTargets >= T.maxNewTargetsPerTurn) break;
    if (assigned.has(c.target.id)) continue;
    if ((surplus.get(c.origin.id) as number) < c.need) continue;
    const extra = difficulty === 'easy' ? 0 : Math.min(2, (surplus.get(c.origin.id) as number) - c.need);
    if (send(c.origin, c.target, c.need + extra) > 0) {
      assigned.add(c.target.id);
      newTargets += 1;
    }
  }

  // ------------------------------------------------------------ coordinated multi-origin strikes (Hard)
  if (T.coordinate && newTargets < T.maxNewTargetsPerTurn) {
    const byTarget = new Map<PlanetId, Candidate>();
    for (const c of candidates) {
      if (assigned.has(c.target.id) || plannedTargets.has(c.target.id)) continue;
      const prev = byTarget.get(c.target.id);
      if (!prev || c.value > prev.value) byTarget.set(c.target.id, c);
    }
    const targets = Array.from(byTarget.values()).sort((a, b) => b.value - a.value).slice(0, 3);
    for (const c of targets) {
      const origins = mine
        .filter((o) => (surplus.get(o.id) as number) > 0)
        .map((o) => ({ o, turns: travel(o, c.target) }))
        .sort((a, b) => a.turns - b.turns)
        .slice(0, 4);
      let power = 0;
      const chosen: { o: PlanetView; turns: number; ships: number }[] = [];
      for (const x of origins) {
        const ships = surplus.get(x.o.id) as number;
        chosen.push({ ...x, ships });
        power += ships * attackOf(x.o);
        const tmax = Math.max(...chosen.map((y) => y.turns));
        const needed = shipsAt(c.target, tmax) * defenceOf(c.target) * T.attackMargin - incomingPower(c.target.id, turn + tmax);
        if (power > needed && chosen.length >= 2 && tmax <= 8) {
          const arrival = turn + tmax;
          // Scale each contribution down to what is actually needed.
          const scale = Math.min(1, (needed + attackOf(x.o) * 2) / power);
          for (const y of chosen) {
            const ships2 = Math.max(1, Math.ceil(y.ships * scale));
            const launchTurn = arrival - y.turns;
            if (launchTurn === turn) send(y.o, c.target, ships2);
            else {
              memory.plans.push({ targetId: c.target.id, originId: y.o.id, ships: ships2, launchTurn, arrivalTurn: arrival });
              surplus.set(y.o.id, Math.max(0, (surplus.get(y.o.id) as number) - ships2));
            }
          }
          assigned.add(c.target.id);
          newTargets += 1;
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------ staging: concentrate forces for targets no single planet can take
  if (T.stagingShare > 0 && enemies.length && turn % T.stagingInterval === 0) {
    const open = candidates.filter((c) => !assigned.has(c.target.id) && !plannedTargets.has(c.target.id));
    if (open.length) {
      const best = open.reduce((a, b) => (b.value / (b.needPower + 1) > a.value / (a.needPower + 1) ? b : a));
      const stage = mine.slice().sort((a, b) => travel(a, best.target) - travel(b, best.target))[0];
      for (const p of mine) {
        if (p.id === stage.id) continue;
        const spare = surplus.get(p.id) as number;
        if (spare >= 8 && travel(p, stage) <= 6) send(p, stage, Math.floor(spare * T.stagingShare));
      }
    }
  }

  // ------------------------------------------------------------ scouting
  if (T.scoutChance > 0 && turn - memory.lastScoutTurn >= 3 && rng.next() < T.scoutChance) {
    const stale = (p: PlanetView) => p.knowledge === 'unexplored' || (p.lastObservedTurn !== null && turn - p.lastObservedTurn > 10 && p.ownerId !== null);
    const options: { o: PlanetView; t: PlanetView; turns: number }[] = [];
    for (const t of others) {
      if (!stale(t) || assigned.has(t.id) || (incoming.get(t.id) ?? []).length) continue;
      if (difficulty === 'normal' && t.ownerId !== null) continue;
      for (const o of mine) if ((avail.get(o.id) as number) > 1 && (surplus.get(o.id) as number) >= 1) options.push({ o, t, turns: travel(o, t) });
    }
    options.sort((a, b) => a.turns - b.turns);
    if (options.length) {
      const pick = options[Math.min(options.length - 1, Math.floor(rng.next() * Math.min(3, options.length)))];
      if (send(pick.o, pick.t, 1) > 0) memory.lastScoutTurn = turn;
    }
  }

  // ------------------------------------------------------------ rear planets feed the front (Hard)
  if (T.rearToFront && mine.length > 1 && enemies.length) {
    const front = mine
      .slice()
      .sort((a, b) => (nearestEnemyTurns.get(a.id) as number) - (nearestEnemyTurns.get(b.id) as number) || productionOf(b) - productionOf(a))[0];
    for (const p of mine) {
      if (p.id === front.id) continue;
      if ((nearestEnemyTurns.get(p.id) as number) <= (nearestEnemyTurns.get(front.id) as number) + 2) continue;
      const spare = surplus.get(p.id) as number;
      if (spare >= 12 && travel(p, front) <= 6) send(p, front, Math.floor(spare * 0.6));
    }
  }

  return done();
}
