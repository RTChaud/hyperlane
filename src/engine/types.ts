import type { PlayerColor } from './data/colors';
import type { RngState } from './rng';

export type PlayerId = string;
export type PlanetId = string;
export type FleetId = string;

export type Difficulty = 'easy' | 'normal' | 'hard';
export type PlayerStatus = 'active' | 'eliminated' | 'surrendered';

/** Player configuration chosen on the New Game screen. */
export interface PlayerSetup {
  id: PlayerId;
  /** Display name (may be custom). */
  name: string;
  /** Species, kept separate from display name for future traits. */
  species: string;
  isHuman: boolean;
  difficulty: Difficulty;
  color: PlayerColor;
}

export interface Player extends PlayerSetup {
  /** Seat order used for planning turns. */
  seat: number;
  status: PlayerStatus;
  eliminatedTurn: number | null;
  /** Reserved for future player logos. */
  logo: string | null;
}

export interface Planet {
  id: PlanetId;
  name: string;
  x: number;
  y: number;
  ownerId: PlayerId | null;
  ships: number;
  production: number;
  attack: number;
  defence: number;
  isStart: boolean;
}

export interface Fleet {
  id: FleetId;
  ownerId: PlayerId;
  originId: PlanetId;
  destinationId: PlanetId;
  ships: number;
  /** Attack score of the departure planet, kept for the whole journey. */
  attack: number;
  departureTurn: number;
  arrivalTurn: number;
  distance: number;
  duration: number;
  /** Standing order that launched this fleet, if any. */
  standingOrderId: string | null;
}

export interface PendingOrder {
  id: string;
  ownerId: PlayerId;
  originId: PlanetId;
  destinationId: PlanetId;
  ships: number;
}

export interface StandingOrder {
  id: string;
  ownerId: PlayerId;
  originId: PlanetId;
  destinationId: PlanetId;
  ships: number;
  active: boolean;
  /** Lower runs first among orders drawing from the same planet. */
  priority: number;
  /** Why the order is paused, when paused automatically. */
  interruptedTurn: number | null;
  createdTurn: number;
}

export interface GameRules {
  fogOfWar: boolean;
  fleetSpeed: number;
  turnLimit: number | null;
  balancedStarts: boolean;
}

export interface GalaxySettings {
  width: number;
  height: number;
  planetCount: number;
}

/** Per-player knowledge of one planet. */
export interface PlanetIntel {
  /** Production, attack and defence permanently known. */
  explored: boolean;
  lastShips: number | null;
  lastObservedTurn: number | null;
}

export type IntelMap = Record<PlayerId, Record<PlanetId, PlanetIntel>>;

export type GameEventType =
  | 'conquered'
  | 'lost'
  | 'defended'
  | 'attackFailed'
  | 'reinforced'
  | 'standingSkipped'
  | 'standingInterrupted'
  | 'standingPurposeChanged'
  | 'playerEliminated'
  | 'surrendered'
  | 'victory'
  | 'defeat'
  | 'draw';

export interface GameEvent {
  id: string;
  turn: number;
  type: GameEventType;
  /** Player who may see this event; null for public events. */
  recipientId: PlayerId | null;
  planetId: PlanetId | null;
  /** Values frozen at the moment of the event. */
  data: Record<string, number | string | boolean | null>;
}

export interface PlayerStats {
  shipsProduced: number;
  shipsDestroyed: number;
  shipsLost: number;
  planetsConquered: number;
  planetsLost: number;
  battlesWon: number;
  battlesLost: number;
  successfulAttacks: number;
  failedAttacks: number;
  successfulDefences: number;
  failedDefences: number;
  fleetsDeployed: number;
}

export interface SnapshotEntry {
  planets: number;
  production: number;
  stationed: number;
  inTransit: number;
  totalShips: number;
  shipsDestroyed: number;
  shipsLost: number;
}

export interface StatsSnapshot {
  turn: number;
  players: Record<PlayerId, SnapshotEntry>;
}

export interface RankingEntry {
  playerId: PlayerId;
  rank: number;
  planets: number;
  production: number;
  ships: number;
  status: PlayerStatus;
}

export interface GameResult {
  outcome: 'victory' | 'draw';
  winnerIds: PlayerId[];
  reason: 'conquest' | 'turnLimit' | 'allEliminated';
  endedTurn: number;
  rankings: RankingEntry[];
}

export interface AiPlan {
  targetId: PlanetId;
  originId: PlanetId;
  ships: number;
  launchTurn: number;
  arrivalTurn: number;
}

export interface AiMemory {
  plans: AiPlan[];
  lastScoutTurn: number;
}

export interface GameState {
  format: 'hyperlane-game';
  saveVersion: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Increments with every change; older revisions never overwrite newer saves. */
  revision: number;
  seed: string;
  galaxy: GalaxySettings;
  rules: GameRules;
  players: Player[];
  planets: Planet[];
  fleets: Fleet[];
  pendingOrders: PendingOrder[];
  standingOrders: StandingOrder[];
  /** Players who have committed their decisions this turn. */
  committed: PlayerId[];
  turn: number;
  phase: 'planning' | 'finished';
  intel: IntelMap;
  events: GameEvent[];
  stats: Record<PlayerId, PlayerStats>;
  snapshots: StatsSnapshot[];
  rng: { combat: RngState; ai: RngState };
  aiMemory: Record<PlayerId, AiMemory>;
  /** Turn whose report each player has dismissed. */
  reportSeen: Record<PlayerId, number>;
  nextSeq: number;
  result: GameResult | null;
  careerRecorded: boolean;
}

export type EngineResult<T = GameState> = { ok: true; state: T } | { ok: false; error: string };
