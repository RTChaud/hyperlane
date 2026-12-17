/**
 * Game creation and the public engine facade.
 */
import { SAVE_VERSION } from './config';
import type { GeneratedGalaxy } from './galaxy';
import { uniqueId } from './ids';
import { observe } from './intel';
import { emptyStats } from './players';
import { seedState } from './rng';
import { recordSnapshot } from './stats';
import type { GameRules, GameState, Player, PlayerSetup } from './types';

export interface NewGameInput {
  name: string;
  players: PlayerSetup[];
  rules: GameRules;
  galaxy: GeneratedGalaxy;
  /** Optional fixed id (tests); a unique id is generated otherwise. */
  id?: string;
  now?: number;
}

export function createGame(input: NewGameInput): GameState {
  const { galaxy } = input;
  if (input.players.length !== galaxy.params.playerCount) {
    throw new Error('Galaxy was generated for a different number of players');
  }
  const now = input.now ?? Date.now();
  const players: Player[] = input.players.map((s, seat) => ({
    ...s,
    name: s.name.trim(),
    seat,
    status: 'active',
    eliminatedTurn: null,
    logo: null,
  }));
  const planets = galaxy.planets.map((g) => ({
    id: g.id,
    name: g.name,
    x: g.x,
    y: g.y,
    ownerId: g.startSlot === null ? null : players[g.startSlot].id,
    ships: g.ships,
    production: g.production,
    attack: g.attack,
    defence: g.defence,
    isStart: g.startSlot !== null,
  }));
  const seed = galaxy.params.seed;
  const state: GameState = {
    format: 'hyperlane-game',
    saveVersion: SAVE_VERSION,
    id: input.id ?? uniqueId('game'),
    name: input.name.trim() || 'Hyperlane',
    createdAt: now,
    updatedAt: now,
    revision: 1,
    seed,
    galaxy: { width: galaxy.params.width, height: galaxy.params.height, planetCount: galaxy.params.planetCount },
    rules: { ...input.rules },
    players,
    planets,
    fleets: [],
    pendingOrders: [],
    standingOrders: [],
    committed: [],
    turn: 1,
    phase: 'planning',
    intel: Object.fromEntries(players.map((p) => [p.id, {}])),
    events: [],
    stats: Object.fromEntries(players.map((p) => [p.id, emptyStats()])),
    snapshots: [],
    rng: { combat: seedState(`combat:${seed}`), ai: seedState(`ai:${seed}`) },
    aiMemory: Object.fromEntries(players.filter((p) => !p.isHuman).map((p) => [p.id, { plans: [], lastScoutTurn: 0 }])),
    reportSeen: {},
    nextSeq: 1,
    result: null,
    careerRecorded: false,
  };
  for (const p of state.planets) if (p.ownerId) observe(state, p.ownerId, p.id, p.ships, state.turn);
  recordSnapshot(state);
  return state;
}

export { issueOrder, updateOrder, cancelOrder, availableShips, reservedShips, routeInfo } from './fleets';
export { createStandingOrder, updateStandingOrder, deleteStandingOrder, moveStandingOrder, standingForecast, standingGroup } from './fleets';
export { commitTurn, resolveTurn, nextPlanner, autoCommitIdle, allCommitted, surrender, hasActions } from './turn';
export { buildView } from './intel';
