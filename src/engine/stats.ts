import { shipsInTransit, shipsStationed, totalProduction } from './state';
import type { GameState, PlayerId, SnapshotEntry, StatsSnapshot } from './types';

export function snapshotEntry(state: GameState, playerId: PlayerId): SnapshotEntry {
  const stationed = shipsStationed(state, playerId);
  const inTransit = shipsInTransit(state, playerId);
  const s = state.stats[playerId];
  return {
    planets: state.planets.filter((p) => p.ownerId === playerId).length,
    production: totalProduction(state, playerId),
    stationed,
    inTransit,
    totalShips: stationed + inTransit,
    shipsDestroyed: s?.shipsDestroyed ?? 0,
    shipsLost: s?.shipsLost ?? 0,
  };
}

export function takeSnapshot(state: GameState): StatsSnapshot {
  const players: Record<PlayerId, SnapshotEntry> = {};
  for (const p of state.players) players[p.id] = snapshotEntry(state, p.id);
  return { turn: state.turn, players };
}

/** Mutates a draft: record (or replace) the snapshot for the current turn. */
export function recordSnapshot(state: GameState): void {
  const snap = takeSnapshot(state);
  state.snapshots = state.snapshots.filter((s) => s.turn !== snap.turn);
  state.snapshots.push(snap);
}

export type ChartMetric = 'planets' | 'production' | 'totalShips' | 'shipsDestroyed' | 'shipsLost';

/** Metrics that are public under fog of war (ownership is always visible). */
export const PUBLIC_METRICS: readonly ChartMetric[] = ['planets'];
