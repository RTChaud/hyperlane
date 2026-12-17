import type { GameState, Planet, PlanetId, Player, PlayerId } from './types';

/** Deep copy for immutable updates; bumps the revision. */
export function draft(state: GameState): GameState {
  const next = structuredClone(state);
  next.revision = state.revision + 1;
  next.updatedAt = Date.now();
  return next;
}

export function planetById(state: GameState, id: PlanetId): Planet | undefined {
  return state.planets.find((p) => p.id === id);
}

export function playerById(state: GameState, id: PlayerId | null | undefined): Player | undefined {
  if (!id) return undefined;
  return state.players.find((p) => p.id === id);
}

export function isActive(player: Player): boolean {
  return player.status === 'active';
}

export function activePlayers(state: GameState): Player[] {
  return state.players.filter(isActive).sort((a, b) => a.seat - b.seat);
}

export function activeHumans(state: GameState): Player[] {
  return activePlayers(state).filter((p) => p.isHuman);
}

export function ownedPlanets(state: GameState, playerId: PlayerId): Planet[] {
  return state.planets.filter((p) => p.ownerId === playerId);
}

export function totalProduction(state: GameState, playerId: PlayerId): number {
  return ownedPlanets(state, playerId).reduce((s, p) => s + p.production, 0);
}

export function shipsInTransit(state: GameState, playerId: PlayerId): number {
  return state.fleets.filter((f) => f.ownerId === playerId).reduce((s, f) => s + f.ships, 0);
}

export function shipsStationed(state: GameState, playerId: PlayerId): number {
  return ownedPlanets(state, playerId).reduce((s, p) => s + p.ships, 0);
}
