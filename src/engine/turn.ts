/**
 * Turn management: committing decisions and simultaneous turn resolution.
 *
 * resolveTurn() is a pure function of the committed state (including the saved
 * RNG state). The resolved state is persisted in one write, so closing the app
 * mid-resolution simply re-runs the identical resolution on next launch.
 */
import { resolveBattle, type CombatParticipant } from './combat';
import { distance, travelTime } from './distance';
import { refreshOwnIntel, observe } from './intel';
import { nextEntityId } from './ids';
import { Rng } from './rng';
import { activePlayers, draft, planetById, playerById } from './state';
import { recordSnapshot } from './stats';
import type { EngineResult, Fleet, GameEvent, GameState, Planet, PlayerId } from './types';
import { applyEliminations, evaluateVictory, finishGame } from './victory';

const NEUTRAL_KEY = 'neutral';

/** A player with no planets has nothing to decide this turn. */
export function hasActions(state: GameState, playerId: PlayerId): boolean {
  return state.planets.some((p) => p.ownerId === playerId);
}

/** Returns a state where idle active players are auto-committed (or the same state). */
export function autoCommitIdle(state: GameState): GameState {
  if (state.phase !== 'planning') return state;
  const idle = activePlayers(state).filter((p) => !state.committed.includes(p.id) && !hasActions(state, p.id));
  if (idle.length === 0) return state;
  const next = draft(state);
  for (const p of idle) next.committed.push(p.id);
  return next;
}

/** Next active player (seat order) who still has to plan, or null if everyone has committed. */
export function nextPlanner(state: GameState): PlayerId | null {
  if (state.phase !== 'planning') return null;
  const p = activePlayers(state).find((pl) => !state.committed.includes(pl.id));
  return p ? p.id : null;
}

export function allCommitted(state: GameState): boolean {
  return state.phase === 'planning' && activePlayers(state).every((p) => state.committed.includes(p.id));
}

export function commitTurn(state: GameState, playerId: PlayerId): EngineResult {
  if (state.phase !== 'planning') return { ok: false, error: 'The game is over.' };
  const player = playerById(state, playerId);
  if (!player || player.status !== 'active') return { ok: false, error: 'This player is not active.' };
  if (state.committed.includes(playerId)) return { ok: false, error: 'Turn already committed.' };
  // Validate pending orders: reservations can never exceed garrisons.
  const byPlanet = new Map<string, number>();
  for (const o of state.pendingOrders.filter((x) => x.ownerId === playerId)) {
    const planet = planetById(state, o.originId);
    if (!planet || planet.ownerId !== playerId) return { ok: false, error: 'An order uses a planet you do not own.' };
    byPlanet.set(o.originId, (byPlanet.get(o.originId) ?? 0) + o.ships);
    if ((byPlanet.get(o.originId) as number) > planet.ships) return { ok: false, error: `Orders from ${planet.name} exceed its ships.` };
  }
  const next = draft(state);
  next.committed.push(playerId);
  return { ok: true, state: next };
}

function pushEvent(state: GameState, e: Omit<GameEvent, 'id' | 'turn'>): void {
  state.events.push({ id: nextEntityId(state, 'e'), turn: state.turn, ...e });
}

function launch(state: GameState, ownerId: PlayerId, origin: Planet, dest: Planet, ships: number, standingOrderId: string | null): Fleet {
  const dist = distance(origin, dest);
  const duration = travelTime(dist, state.rules.fleetSpeed);
  return {
    id: nextEntityId(state, 'f'),
    ownerId,
    originId: origin.id,
    destinationId: dest.id,
    ships,
    attack: origin.attack,
    departureTurn: state.turn,
    arrivalTurn: state.turn + duration,
    distance: dist,
    duration,
    standingOrderId,
  };
}

export interface ResolutionSummary {
  produced: number;
  destroyed: number;
}

/** Resolve a complete turn. Requires every active player to have committed. */
export function resolveTurn(input: GameState): EngineResult {
  if (input.phase !== 'planning') return { ok: false, error: 'The game is over.' };
  if (!allCommitted(input)) return { ok: false, error: 'Not every player has committed.' };
  const state = draft(input);
  const rng = new Rng(state.rng.combat);
  const seatOf = (id: PlayerId) => playerById(state, id)?.seat ?? 0;

  // 1–2. Collect and validate manual departures.
  const departures: Fleet[] = [];
  const remaining = new Map<string, number>(state.planets.map((p) => [p.id, p.ships]));
  const manual = state.pendingOrders.slice().sort((a, b) => seatOf(a.ownerId) - seatOf(b.ownerId) || (a.id < b.id ? -1 : 1));
  for (const o of manual) {
    const origin = planetById(state, o.originId);
    const dest = planetById(state, o.destinationId);
    const owner = playerById(state, o.ownerId);
    if (!origin || !dest || !owner || owner.status !== 'active' || origin.ownerId !== o.ownerId || o.originId === o.destinationId) continue;
    const left = remaining.get(origin.id) as number;
    if (!Number.isInteger(o.ships) || o.ships <= 0 || o.ships > left) continue;
    remaining.set(origin.id, left - o.ships);
    departures.push(launch(state, o.ownerId, origin, dest, o.ships, null));
  }

  // 3. Standing orders use the ships that remain.
  const standing = state.standingOrders
    .slice()
    .sort((a, b) => seatOf(a.ownerId) - seatOf(b.ownerId) || (a.originId < b.originId ? -1 : a.originId > b.originId ? 1 : 0) || a.priority - b.priority || (a.id < b.id ? -1 : 1));
  for (const s of standing) {
    if (!s.active) continue;
    const origin = planetById(state, s.originId);
    const dest = planetById(state, s.destinationId);
    if (!origin || !dest) continue;
    if (origin.ownerId !== s.ownerId) {
      s.active = false;
      s.interruptedTurn = state.turn;
      pushEvent(state, {
        type: 'standingInterrupted',
        recipientId: s.ownerId,
        planetId: origin.id,
        data: { orderId: s.id, origin: origin.name, destination: dest.name, ships: s.ships },
      });
      continue;
    }
    const left = remaining.get(origin.id) as number;
    if (left >= s.ships) {
      remaining.set(origin.id, left - s.ships);
      departures.push(launch(state, s.ownerId, origin, dest, s.ships, s.id));
    } else {
      pushEvent(state, {
        type: 'standingSkipped',
        recipientId: s.ownerId,
        planetId: origin.id,
        data: { orderId: s.id, origin: origin.name, destination: dest.name, ships: s.ships, available: left },
      });
    }
  }

  // 4–5. Remove departing ships and create fleets.
  for (const p of state.planets) p.ships = remaining.get(p.id) as number;
  for (const f of departures) {
    state.fleets.push(f);
    state.stats[f.ownerId].fleetsDeployed += 1;
  }

  // 6. Production on owned planets.
  for (const p of state.planets) {
    if (p.ownerId) {
      p.ships += p.production;
      state.stats[p.ownerId].shipsProduced += p.production;
    }
  }

  // 7. Advance the turn.
  state.turn += 1;
  const ownersBefore = new Map(state.planets.map((p) => [p.id, p.ownerId]));

  // 8. Fleets arriving now.
  const arriving = state.fleets.filter((f) => f.arrivalTurn <= state.turn);
  const byDest = new Map<string, Fleet[]>();
  for (const f of arriving) {
    const list = byDest.get(f.destinationId) ?? [];
    list.push(f);
    byDest.set(f.destinationId, list);
  }
  const destIds = Array.from(byDest.keys()).sort();

  for (const destId of destIds) {
    const planet = planetById(state, destId) as Planet;
    const fleets = byDest.get(destId) as Fleet[];

    // 9. Friendly reinforcements join the garrison before combat.
    const friendly = fleets.filter((f) => planet.ownerId !== null && f.ownerId === planet.ownerId);
    if (friendly.length) {
      const ships = friendly.reduce((s, f) => s + f.ships, 0);
      planet.ships += ships;
      pushEvent(state, {
        type: 'reinforced',
        recipientId: planet.ownerId,
        planetId: planet.id,
        data: { planet: planet.name, ships, fleets: friendly.length },
      });
    }

    // 10. Hostile arrivals grouped by owner.
    const hostile = fleets.filter((f) => !(planet.ownerId !== null && f.ownerId === planet.ownerId));
    if (!hostile.length) continue;
    const groups = new Map<PlayerId, Fleet[]>();
    for (const f of hostile) {
      const g = groups.get(f.ownerId) ?? [];
      g.push(f);
      groups.set(f.ownerId, g);
    }
    resolvePlanetBattle(state, planet, groups, rng);
  }

  // 13. Remove resolved fleets.
  const arrivedIds = new Set(arriving.map((f) => f.id));
  state.fleets = state.fleets.filter((f) => !arrivedIds.has(f.id));

  // Standing order maintenance after ownership changes.
  for (const s of state.standingOrders) {
    const origin = planetById(state, s.originId);
    const dest = planetById(state, s.destinationId);
    if (!origin || !dest) continue;
    if (s.active && origin.ownerId !== s.ownerId) {
      s.active = false;
      s.interruptedTurn = state.turn;
      pushEvent(state, {
        type: 'standingInterrupted',
        recipientId: s.ownerId,
        planetId: origin.id,
        data: { orderId: s.id, origin: origin.name, destination: dest.name, ships: s.ships },
      });
    }
    const before = ownersBefore.get(dest.id);
    if (before !== dest.ownerId && origin.ownerId === s.ownerId) {
      const describe = (id: PlayerId | null | undefined) => (id ? (id === s.ownerId ? 'you' : playerById(state, id)?.name ?? 'unknown') : 'neutral');
      pushEvent(state, {
        type: 'standingPurposeChanged',
        recipientId: s.ownerId,
        planetId: dest.id,
        data: {
          orderId: s.id,
          origin: origin.name,
          destination: dest.name,
          from: describe(before),
          to: describe(dest.ownerId),
          nowFriendly: dest.ownerId === s.ownerId,
        },
      });
    }
  }

  // 14. Intelligence.
  refreshOwnIntel(state);

  // 15. Elimination.
  applyEliminations(state);

  // 16. Victory and turn limit.
  state.rng.combat = rng.state();
  state.pendingOrders = [];
  state.committed = [];
  const result = evaluateVictory(state);
  if (result) finishGame(state, result);

  // 18. Statistics snapshot.
  recordSnapshot(state);
  return { ok: true, state };
}

function resolvePlanetBattle(state: GameState, planet: Planet, groups: Map<PlayerId, Fleet[]>, rng: Rng): void {
  const defenderKey = planet.ownerId ?? NEUTRAL_KEY;
  const defenderShips = planet.ships;
  const participants: CombatParticipant[] = [];
  if (defenderShips > 0) participants.push({ key: defenderKey, ships: defenderShips, power: defenderShips * planet.defence });
  const attackerShips = new Map<PlayerId, number>();
  for (const [owner, fleets] of groups) {
    const ships = fleets.reduce((s, f) => s + f.ships, 0);
    attackerShips.set(owner, ships);
    participants.push({ key: owner, ships, power: fleets.reduce((s, f) => s + f.ships * f.attack, 0) });
  }

  const outcome = resolveBattle(participants, () => rng.next());
  const previousOwner = planet.ownerId;
  const defenderWon = outcome.winnerKey === defenderKey && defenderShips > 0;
  const winnerName = defenderWon ? (previousOwner ? playerById(state, previousOwner)?.name ?? '' : 'Neutral') : playerById(state, outcome.winnerKey)?.name ?? '';

  if (defenderWon) {
    planet.ships = outcome.survivors;
  } else {
    planet.ownerId = outcome.winnerKey;
    planet.ships = outcome.survivors;
  }

  const lossOf = (key: string) => outcome.losses[key] ?? 0;
  const killsOf = (key: string) => outcome.kills[key] ?? 0;
  const totalEnemy = (key: string) => participants.filter((p) => p.key !== key).reduce((s, p) => s + p.ships, 0);
  const attackerNames = Array.from(groups.keys())
    .map((id) => playerById(state, id)?.name ?? '')
    .sort()
    .join(', ');

  // Attackers.
  for (const [owner] of groups) {
    const stats = state.stats[owner];
    const committed = attackerShips.get(owner) as number;
    stats.shipsLost += lossOf(owner);
    stats.shipsDestroyed += killsOf(owner);
    const won = outcome.winnerKey === owner;
    const contested = participants.length > 1;
    if (won) {
      stats.planetsConquered += 1;
      stats.successfulAttacks += 1;
      if (contested) stats.battlesWon += 1;
      pushEvent(state, {
        type: 'conquered',
        recipientId: owner,
        planetId: planet.id,
        data: {
          planet: planet.name,
          previousOwner: previousOwner ? playerById(state, previousOwner)?.name ?? '' : 'Neutral',
          enemyShipsDestroyed: totalEnemy(owner),
          shipsLost: lossOf(owner),
          survivors: outcome.survivors,
          committed,
          upset: outcome.upset,
          tie: outcome.tie,
          defenderShips,
        },
      });
    } else {
      stats.failedAttacks += 1;
      stats.battlesLost += 1;
      pushEvent(state, {
        type: 'attackFailed',
        recipientId: owner,
        planetId: planet.id,
        data: {
          planet: planet.name,
          winner: winnerName,
          shipsLost: lossOf(owner),
          enemyShipsDestroyed: killsOf(owner),
          defenderShips,
          remainingGarrison: planet.ships,
          committed,
          upset: outcome.upset,
        },
      });
    }
    // Attacking reveals the planet, even when unsuccessful.
    observe(state, owner, planet.id, planet.ships, state.turn);
  }

  // Owned defender.
  if (previousOwner) {
    const stats = state.stats[previousOwner];
    stats.shipsLost += lossOf(previousOwner);
    stats.shipsDestroyed += killsOf(previousOwner);
    if (defenderWon) {
      stats.successfulDefences += 1;
      stats.battlesWon += 1;
      pushEvent(state, {
        type: 'defended',
        recipientId: previousOwner,
        planetId: planet.id,
        data: {
          planet: planet.name,
          attackers: attackerNames,
          enemyShipsDestroyed: totalEnemy(previousOwner),
          shipsLost: lossOf(previousOwner),
          survivors: outcome.survivors,
          upset: outcome.upset,
        },
      });
    } else {
      stats.failedDefences += 1;
      stats.planetsLost += 1;
      if (defenderShips > 0) stats.battlesLost += 1;
      pushEvent(state, {
        type: 'lost',
        recipientId: previousOwner,
        planetId: planet.id,
        data: {
          planet: planet.name,
          newOwner: winnerName,
          shipsLost: lossOf(previousOwner),
          enemyShipsDestroyed: killsOf(previousOwner),
          remainingGarrison: planet.ships,
        },
      });
      observe(state, previousOwner, planet.id, planet.ships, state.turn);
    }
  }
}

/** Surrender: planets turn neutral with their garrisons; fleets and orders are removed. */
export function surrender(state: GameState, playerId: PlayerId): EngineResult {
  const player = playerById(state, playerId);
  if (state.phase !== 'planning') return { ok: false, error: 'The game is over.' };
  if (!player || player.status !== 'active') return { ok: false, error: 'This player is not active.' };
  const next = draft(state);
  const p = playerById(next, playerId) as NonNullable<ReturnType<typeof playerById>>;
  for (const planet of next.planets) if (planet.ownerId === playerId) planet.ownerId = null;
  next.fleets = next.fleets.filter((f) => f.ownerId !== playerId);
  next.standingOrders = next.standingOrders.filter((s) => s.ownerId !== playerId);
  next.pendingOrders = next.pendingOrders.filter((o) => o.ownerId !== playerId);
  next.committed = next.committed.filter((id) => id !== playerId);
  p.status = 'surrendered';
  p.eliminatedTurn = next.turn;
  next.events.push({
    id: nextEntityId(next, 'e'),
    turn: next.turn,
    type: 'surrendered',
    recipientId: null,
    planetId: null,
    data: { playerId, playerName: p.name },
  });
  const result = evaluateVictory(next);
  if (result && result.reason !== 'turnLimit') {
    finishGame(next, result);
    recordSnapshot(next);
  }
  return { ok: true, state: next };
}
