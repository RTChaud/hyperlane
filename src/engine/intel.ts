/**
 * Intelligence and fog of war. Each player has independent records.
 * Knowledge is only ever exposed through buildView(), which is the single
 * gateway used by both the user interface and the AI.
 */
import { activePlayers, playerById, totalProduction, shipsInTransit, shipsStationed } from './state';
import type {
  Difficulty,
  Fleet,
  GalaxySettings,
  GameRules,
  GameState,
  PendingOrder,
  PlanetId,
  PlanetIntel,
  PlayerId,
  PlayerStatus,
  StandingOrder,
} from './types';
import type { PlayerColor } from './data/colors';

export function emptyIntel(): PlanetIntel {
  return { explored: false, lastShips: null, lastObservedTurn: null };
}

export function intelFor(state: GameState, playerId: PlayerId, planetId: PlanetId): PlanetIntel {
  return state.intel[playerId]?.[planetId] ?? emptyIntel();
}

/** Mutates a draft: record an observation of a planet's garrison. */
export function observe(state: GameState, playerId: PlayerId, planetId: PlanetId, ships: number, turn: number): void {
  if (!state.intel[playerId]) state.intel[playerId] = {};
  state.intel[playerId][planetId] = { explored: true, lastShips: ships, lastObservedTurn: turn };
}

/** Mutates a draft: every active player observes their own planets. */
export function refreshOwnIntel(state: GameState): void {
  for (const planet of state.planets) {
    if (planet.ownerId) observe(state, planet.ownerId, planet.id, planet.ships, state.turn);
  }
}

// ---------------------------------------------------------------- views

export type KnowledgeLevel = 'full' | 'explored' | 'unexplored';

export interface PlanetView {
  id: PlanetId;
  name: string;
  x: number;
  y: number;
  ownerId: PlayerId | null;
  isStart: boolean;
  knowledge: KnowledgeLevel;
  /** Current ship count when known. */
  ships: number | null;
  /** Last observed ship count (only when the current count is unknown). */
  lastShips: number | null;
  lastObservedTurn: number | null;
  production: number | null;
  attack: number | null;
  defence: number | null;
}

export interface PlayerPublicView {
  id: PlayerId;
  name: string;
  species: string;
  color: PlayerColor;
  isHuman: boolean;
  difficulty: Difficulty;
  seat: number;
  status: PlayerStatus;
  eliminatedTurn: number | null;
  /** Ownership is public. */
  planetCount: number;
  /** Only present when visible to the viewer. */
  production: number | null;
  stationed: number | null;
  inTransit: number | null;
}

export interface PlayerView {
  /** null when the view is omniscient (spectator or finished game). */
  viewerId: PlayerId | null;
  omniscient: boolean;
  turn: number;
  phase: GameState['phase'];
  rules: GameRules;
  galaxy: GalaxySettings;
  players: PlayerPublicView[];
  planets: PlanetView[];
  /** Fleets the viewer can see (own fleets, plus all fleets without fog). */
  fleets: Fleet[];
  pendingOrders: PendingOrder[];
  standingOrders: StandingOrder[];
  committed: boolean;
}

export function canSeeEverything(state: GameState, viewerId: PlayerId | null): boolean {
  return viewerId === null || !state.rules.fogOfWar || state.phase === 'finished';
}

/**
 * Restricted knowledge for one player. Pass viewerId = null for an omniscient
 * spectator view (only used when no human player is still active, or after the game).
 */
export function buildView(state: GameState, viewerId: PlayerId | null): PlayerView {
  const omniscient = canSeeEverything(state, viewerId);
  const planets: PlanetView[] = state.planets.map((p) => {
    const base = { id: p.id, name: p.name, x: p.x, y: p.y, ownerId: p.ownerId, isStart: p.isStart };
    if (omniscient || p.ownerId === viewerId) {
      return {
        ...base,
        knowledge: 'full',
        ships: p.ships,
        lastShips: null,
        lastObservedTurn: null,
        production: p.production,
        attack: p.attack,
        defence: p.defence,
      };
    }
    const intel = intelFor(state, viewerId as PlayerId, p.id);
    if (intel.explored) {
      return {
        ...base,
        knowledge: 'explored',
        ships: null,
        lastShips: intel.lastShips,
        lastObservedTurn: intel.lastObservedTurn,
        production: p.production,
        attack: p.attack,
        defence: p.defence,
      };
    }
    return {
      ...base,
      knowledge: 'unexplored',
      ships: null,
      lastShips: null,
      lastObservedTurn: null,
      production: null,
      attack: null,
      defence: null,
    };
  });

  const players: PlayerPublicView[] = state.players
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map((pl) => {
      const visible = omniscient || pl.id === viewerId;
      return {
        id: pl.id,
        name: pl.name,
        species: pl.species,
        color: pl.color,
        isHuman: pl.isHuman,
        difficulty: pl.difficulty,
        seat: pl.seat,
        status: pl.status,
        eliminatedTurn: pl.eliminatedTurn,
        planetCount: state.planets.filter((p) => p.ownerId === pl.id).length,
        production: visible ? totalProduction(state, pl.id) : null,
        stationed: visible ? shipsStationed(state, pl.id) : null,
        inTransit: visible ? shipsInTransit(state, pl.id) : null,
      };
    });

  const fleets = state.fleets.filter((f) => omniscient || f.ownerId === viewerId).map((f) => ({ ...f }));
  const pendingOrders = viewerId ? state.pendingOrders.filter((o) => o.ownerId === viewerId).map((o) => ({ ...o })) : [];
  const standingOrders = viewerId ? state.standingOrders.filter((o) => o.ownerId === viewerId).map((o) => ({ ...o })) : [];

  return {
    viewerId,
    omniscient,
    turn: state.turn,
    phase: state.phase,
    rules: { ...state.rules },
    galaxy: { ...state.galaxy },
    players,
    planets,
    fleets,
    pendingOrders,
    standingOrders,
    committed: viewerId ? state.committed.includes(viewerId) : false,
  };
}

/** Whether a spectator (omniscient) view is allowed right now. */
export function spectatorAllowed(state: GameState): boolean {
  return state.phase === 'finished' || activePlayers(state).every((p) => !p.isHuman);
}

export function viewerName(state: GameState, viewerId: PlayerId | null): string {
  return playerById(state, viewerId)?.name ?? 'Spectator';
}
