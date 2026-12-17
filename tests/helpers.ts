import { createGame, generateGalaxy, DEFAULT_RULES, type GameRules, type GameState, type PlayerSetup, type Difficulty } from '../src/engine';
import type { PlayerColor } from '../src/engine/data/colors';

const COLORS: PlayerColor[] = ['orange', 'blue', 'green', 'purple', 'red', 'yellow'];
const NAMES = ['Wookiees', 'Gungans', 'Ewoks', 'Jawas', 'Hutts', 'Rodians'];

export function setups(count: number, humans = 0, difficulty: Difficulty = 'normal'): PlayerSetup[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `P${i + 1}`,
    name: NAMES[i],
    species: NAMES[i],
    isHuman: i < humans,
    difficulty,
    color: COLORS[i],
  }));
}

export function newGame(opts: { players?: number; humans?: number; seed?: string; rules?: Partial<GameRules>; difficulty?: Difficulty; width?: number; height?: number; planets?: number } = {}): GameState {
  const players = opts.players ?? 2;
  const g = generateGalaxy({
    width: opts.width ?? 10,
    height: opts.height ?? 15,
    planetCount: opts.planets ?? 10,
    playerCount: players,
    balanced: true,
    seed: opts.seed ?? 'test-seed',
  });
  if (!g.ok) throw new Error(g.issue.message);
  return createGame({ name: 'Test', players: setups(players, opts.humans ?? 0, opts.difficulty), rules: { ...DEFAULT_RULES, ...opts.rules }, galaxy: g.galaxy, id: 'game_test', now: 0 });
}

/** Replace planets with a hand-made layout for precise rule tests. */
export function withPlanets(state: GameState, planets: Array<Partial<GameState['planets'][number]> & { id: string; x: number; y: number }>): GameState {
  const s = structuredClone(state);
  s.planets = planets.map((p, i) => ({
    name: `Planet ${i}`,
    ownerId: null,
    ships: 10,
    production: 5,
    attack: 70,
    defence: 70,
    isStart: false,
    ...p,
  }));
  s.fleets = [];
  s.pendingOrders = [];
  s.standingOrders = [];
  s.intel = Object.fromEntries(s.players.map((p) => [p.id, {}]));
  return s;
}

export function totalShips(state: GameState): number {
  return state.planets.reduce((s, p) => s + p.ships, 0) + state.fleets.reduce((s, f) => s + f.ships, 0);
}
