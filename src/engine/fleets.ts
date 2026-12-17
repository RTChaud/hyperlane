/**
 * Fleet orders: pending (manual) orders with reservations, and standing orders.
 */
import { distance, travelTime } from './distance';
import { nextEntityId } from './ids';
import { draft, planetById, playerById } from './state';
import type { EngineResult, GameState, PendingOrder, PlanetId, PlayerId, StandingOrder } from './types';

/** Ships reserved by a player's pending orders on a planet. */
export function reservedShips(state: GameState, planetId: PlanetId, ownerId: PlayerId, excludeOrderId?: string): number {
  return state.pendingOrders
    .filter((o) => o.originId === planetId && o.ownerId === ownerId && o.id !== excludeOrderId)
    .reduce((s, o) => s + o.ships, 0);
}

/** Ships on a planet not yet reserved by the owner's pending orders. */
export function availableShips(state: GameState, planetId: PlanetId, ownerId: PlayerId, excludeOrderId?: string): number {
  const planet = planetById(state, planetId);
  if (!planet || planet.ownerId !== ownerId) return 0;
  return Math.max(0, planet.ships - reservedShips(state, planetId, ownerId, excludeOrderId));
}

function canPlan(state: GameState, playerId: PlayerId): string | null {
  if (state.phase !== 'planning') return 'The game is over.';
  const player = playerById(state, playerId);
  if (!player || player.status !== 'active') return 'This player is no longer active.';
  if (state.committed.includes(playerId)) return 'Orders for this turn have already been committed.';
  return null;
}

export function validateRoute(state: GameState, ownerId: PlayerId, originId: PlanetId, destinationId: PlanetId): string | null {
  const origin = planetById(state, originId);
  const dest = planetById(state, destinationId);
  if (!origin) return 'Unknown origin planet.';
  if (!dest) return 'Unknown destination planet.';
  if (origin.ownerId !== ownerId) return `${origin.name} is not yours.`;
  if (originId === destinationId) return 'Choose a different destination.';
  return null;
}

function validateShipCount(ships: number, available: number): string | null {
  if (!Number.isFinite(ships) || !Number.isInteger(ships)) return 'Enter a whole number of ships.';
  if (ships <= 0) return 'Send at least one ship.';
  if (ships > available) return `Only ${available} ship${available === 1 ? '' : 's'} available.`;
  return null;
}

export function issueOrder(
  state: GameState,
  ownerId: PlayerId,
  originId: PlanetId,
  destinationId: PlanetId,
  ships: number,
  options: { inPlace?: boolean } = {},
): EngineResult {
  const err = canPlan(state, ownerId) ?? validateRoute(state, ownerId, originId, destinationId) ?? validateShipCount(ships, availableShips(state, originId, ownerId));
  if (err) return { ok: false, error: err };
  const next = options.inPlace ? state : draft(state);
  const order: PendingOrder = { id: nextEntityId(next, 'o'), ownerId, originId, destinationId, ships };
  next.pendingOrders.push(order);
  return { ok: true, state: next };
}

export function updateOrder(state: GameState, ownerId: PlayerId, orderId: string, changes: { destinationId?: PlanetId; ships?: number }): EngineResult {
  const order = state.pendingOrders.find((o) => o.id === orderId);
  if (!order || order.ownerId !== ownerId) return { ok: false, error: 'Order not found.' };
  const destinationId = changes.destinationId ?? order.destinationId;
  const ships = changes.ships ?? order.ships;
  const err =
    canPlan(state, ownerId) ??
    validateRoute(state, ownerId, order.originId, destinationId) ??
    validateShipCount(ships, availableShips(state, order.originId, ownerId, orderId));
  if (err) return { ok: false, error: err };
  const next = draft(state);
  const o = next.pendingOrders.find((x) => x.id === orderId) as PendingOrder;
  o.destinationId = destinationId;
  o.ships = ships;
  return { ok: true, state: next };
}

export function cancelOrder(state: GameState, ownerId: PlayerId, orderId: string): EngineResult {
  const err = canPlan(state, ownerId);
  if (err) return { ok: false, error: err };
  if (!state.pendingOrders.some((o) => o.id === orderId && o.ownerId === ownerId)) return { ok: false, error: 'Order not found.' };
  const next = draft(state);
  next.pendingOrders = next.pendingOrders.filter((o) => o.id !== orderId);
  return { ok: true, state: next };
}

export function routeInfo(state: GameState, originId: PlanetId, destinationId: PlanetId) {
  const a = planetById(state, originId);
  const b = planetById(state, destinationId);
  if (!a || !b) return null;
  const d = distance(a, b);
  const t = travelTime(d, state.rules.fleetSpeed);
  return { distance: d, duration: t, arrivalTurn: state.turn + t };
}

// ---------------------------------------------------------------- standing orders

function standingDuplicate(state: GameState, ownerId: PlayerId, originId: PlanetId, destinationId: PlanetId, excludeId?: string) {
  return state.standingOrders.find(
    (s) => s.ownerId === ownerId && s.originId === originId && s.destinationId === destinationId && s.id !== excludeId,
  );
}

export function createStandingOrder(state: GameState, ownerId: PlayerId, originId: PlanetId, destinationId: PlanetId, ships: number): EngineResult {
  const err =
    canPlan(state, ownerId) ??
    validateRoute(state, ownerId, originId, destinationId) ??
    (Number.isInteger(ships) && ships > 0 ? null : 'Ships per turn must be a whole number above zero.');
  if (err) return { ok: false, error: err };
  if (standingDuplicate(state, ownerId, originId, destinationId)) {
    return { ok: false, error: 'A standing order for this route already exists. Edit it instead.' };
  }
  const next = draft(state);
  const samePlanet = next.standingOrders.filter((s) => s.ownerId === ownerId && s.originId === originId);
  const order: StandingOrder = {
    id: nextEntityId(next, 's'),
    ownerId,
    originId,
    destinationId,
    ships,
    active: true,
    priority: samePlanet.length ? Math.max(...samePlanet.map((s) => s.priority)) + 1 : 1,
    interruptedTurn: null,
    createdTurn: state.turn,
  };
  next.standingOrders.push(order);
  return { ok: true, state: next };
}

export function updateStandingOrder(
  state: GameState,
  ownerId: PlayerId,
  id: string,
  changes: { destinationId?: PlanetId; ships?: number; active?: boolean },
): EngineResult {
  const order = state.standingOrders.find((s) => s.id === id && s.ownerId === ownerId);
  if (!order) return { ok: false, error: 'Standing order not found.' };
  const err = canPlan(state, ownerId);
  if (err) return { ok: false, error: err };
  const destinationId = changes.destinationId ?? order.destinationId;
  const ships = changes.ships ?? order.ships;
  if (!Number.isInteger(ships) || ships <= 0) return { ok: false, error: 'Ships per turn must be a whole number above zero.' };
  if (destinationId === order.originId) return { ok: false, error: 'Choose a different destination.' };
  if (standingDuplicate(state, ownerId, order.originId, destinationId, id)) {
    return { ok: false, error: 'A standing order for this route already exists.' };
  }
  if (changes.active === true) {
    const origin = planetById(state, order.originId);
    if (!origin || origin.ownerId !== ownerId) return { ok: false, error: 'You no longer control the origin planet.' };
  }
  const next = draft(state);
  const o = next.standingOrders.find((s) => s.id === id) as StandingOrder;
  o.destinationId = destinationId;
  o.ships = ships;
  if (changes.active !== undefined) {
    o.active = changes.active;
    if (changes.active) o.interruptedTurn = null;
  }
  return { ok: true, state: next };
}

export function deleteStandingOrder(state: GameState, ownerId: PlayerId, id: string): EngineResult {
  const err = canPlan(state, ownerId);
  if (err) return { ok: false, error: err };
  if (!state.standingOrders.some((s) => s.id === id && s.ownerId === ownerId)) return { ok: false, error: 'Standing order not found.' };
  const next = draft(state);
  next.standingOrders = next.standingOrders.filter((s) => s.id !== id);
  return { ok: true, state: next };
}

/** Move a standing order earlier (-1) or later (+1) among orders from the same planet. */
export function moveStandingOrder(state: GameState, ownerId: PlayerId, id: string, direction: -1 | 1): EngineResult {
  const err = canPlan(state, ownerId);
  if (err) return { ok: false, error: err };
  const order = state.standingOrders.find((s) => s.id === id && s.ownerId === ownerId);
  if (!order) return { ok: false, error: 'Standing order not found.' };
  const group = standingGroup(state, ownerId, order.originId);
  const idx = group.findIndex((s) => s.id === id);
  const swapWith = group[idx + direction];
  if (!swapWith) return { ok: true, state };
  const next = draft(state);
  const a = next.standingOrders.find((s) => s.id === id) as StandingOrder;
  const b = next.standingOrders.find((s) => s.id === swapWith.id) as StandingOrder;
  [a.priority, b.priority] = [b.priority, a.priority];
  return { ok: true, state: next };
}

/** Standing orders from one planet in execution order. */
export function standingGroup(state: GameState, ownerId: PlayerId, originId: PlanetId): StandingOrder[] {
  return state.standingOrders
    .filter((s) => s.ownerId === ownerId && s.originId === originId)
    .sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1));
}

/**
 * Forecast of a standing order's next execution given current pending orders.
 * Earlier standing orders from the same planet are taken into account.
 */
export function standingForecast(state: GameState, order: StandingOrder): { willRun: boolean; available: number; reason: string | null } {
  const origin = planetById(state, order.originId);
  if (!order.active) return { willRun: false, available: 0, reason: 'Paused' };
  if (!origin || origin.ownerId !== order.ownerId) return { willRun: false, available: 0, reason: 'Origin lost' };
  let remaining = availableShips(state, order.originId, order.ownerId);
  for (const s of standingGroup(state, order.ownerId, order.originId)) {
    if (!s.active) continue;
    if (s.id === order.id) break;
    if (remaining >= s.ships) remaining -= s.ships;
  }
  return remaining >= order.ships
    ? { willRun: true, available: remaining, reason: null }
    : { willRun: false, available: remaining, reason: `Only ${remaining} available` };
}
