/**
 * Versioned save format: validation, migration and backup containers.
 */
import { SAVE_VERSION } from './config';
import type { GameState } from './types';

export interface CompletedGameRecord {
  /** Same id as the game, so a finished game is never counted twice. */
  gameId: string;
  name: string;
  completedAt: number;
  playerCount: number;
  width: number;
  height: number;
  planetCount: number;
  /** Difficulty of the AI opponents ("mixed" when they differ, "none" when no AI). */
  difficulty: 'easy' | 'normal' | 'hard' | 'mixed' | 'none';
  fogOfWar: boolean;
  turns: number;
  winnerNames: string[];
  outcome: 'victory' | 'draw';
  aiOnly: boolean;
  humans: HumanResult[];
}

export interface HumanResult {
  playerId: string;
  name: string;
  species: string;
  result: 'win' | 'loss' | 'draw';
  opponents: number;
  planetsConquered: number;
  planetsLost: number;
  shipsProduced: number;
  shipsDestroyed: number;
  shipsLost: number;
  battlesWon: number;
  battlesLost: number;
}

export interface AppSettings {
  sound: boolean;
  animations: boolean;
  showGrid: boolean;
  showRoutes: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = { sound: true, animations: true, showGrid: false, showRoutes: true };

export interface GameExport {
  format: 'hyperlane-game-export';
  saveVersion: number;
  exportedAt: number;
  game: GameState;
}

export interface BackupExport {
  format: 'hyperlane-backup';
  saveVersion: number;
  exportedAt: number;
  games: GameState[];
  records: CompletedGameRecord[];
  settings: AppSettings;
  gameCounter: number;
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** Migrations keyed by the version they upgrade from. */
const MIGRATIONS: Record<number, Migration> = {
  // 1: (raw) => ({ ...raw, saveVersion: 2, newField: default }),
};

export function migrateGame(raw: unknown): { ok: true; state: GameState } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Not a saved game.' };
  let obj = raw as Record<string, unknown>;
  let version = obj.saveVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, error: 'Missing save version.' };
  if (version > SAVE_VERSION) return { ok: false, error: 'This save was made by a newer version of Hyperlane.' };
  while ((version as number) < SAVE_VERSION) {
    const m = MIGRATIONS[version as number];
    if (!m) return { ok: false, error: `No migration from save version ${version}.` };
    obj = m(obj);
    version = obj.saveVersion;
  }
  const errors = validateGameState(obj);
  if (errors.length) return { ok: false, error: `Invalid save: ${errors[0]}` };
  return { ok: true, state: obj as unknown as GameState };
}

const isInt = (v: unknown, min = 0) => typeof v === 'number' && Number.isInteger(v) && v >= min;
const isStr = (v: unknown) => typeof v === 'string' && v.length > 0;

/** Structural validation of a game state. Returns a list of problems. */
export function validateGameState(raw: unknown): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return ['not an object'];
  const s = raw as Partial<GameState>;
  if (s.format !== 'hyperlane-game') errors.push('wrong format');
  if (!isStr(s.id)) errors.push('missing id');
  if (typeof s.name !== 'string') errors.push('missing name');
  if (!isInt(s.turn, 1)) errors.push('invalid turn');
  if (!isInt(s.revision, 0)) errors.push('invalid revision');
  if (s.phase !== 'planning' && s.phase !== 'finished') errors.push('invalid phase');
  if (!s.rules || typeof s.rules.fogOfWar !== 'boolean' || !isInt(s.rules.fleetSpeed, 1)) errors.push('invalid rules');
  if (!s.galaxy || !isInt(s.galaxy.width, 1) || !isInt(s.galaxy.height, 1)) errors.push('invalid galaxy');
  if (!Array.isArray(s.players) || s.players.length < 2) errors.push('invalid players');
  if (!Array.isArray(s.planets) || s.planets.length < 1) errors.push('invalid planets');
  if (!Array.isArray(s.fleets)) errors.push('invalid fleets');
  if (!Array.isArray(s.pendingOrders) || !Array.isArray(s.standingOrders) || !Array.isArray(s.committed)) errors.push('invalid orders');
  if (!s.intel || typeof s.intel !== 'object' || !s.stats || typeof s.stats !== 'object') errors.push('invalid intelligence');
  if (!Array.isArray(s.events) || !Array.isArray(s.snapshots)) errors.push('invalid history');
  if (!s.rng || !s.rng.combat || !s.rng.ai) errors.push('missing random state');
  if (errors.length) return errors;

  const playerIds = new Set<string>();
  for (const p of s.players as GameState['players']) {
    if (!isStr(p.id) || playerIds.has(p.id)) errors.push('duplicate or missing player id');
    playerIds.add(p.id);
    if (!['active', 'eliminated', 'surrendered'].includes(p.status)) errors.push('invalid player status');
  }
  const planetIds = new Set<string>();
  for (const p of s.planets as GameState['planets']) {
    if (!isStr(p.id) || planetIds.has(p.id)) errors.push('duplicate or missing planet id');
    planetIds.add(p.id);
    if (!isInt(p.ships) || !isInt(p.production) || !isInt(p.attack) || !isInt(p.defence)) errors.push(`invalid values on ${p.name}`);
    if (!isInt(p.x) || !isInt(p.y)) errors.push('invalid coordinates');
    if (p.ownerId !== null && !playerIds.has(p.ownerId)) errors.push('unknown planet owner');
  }
  for (const f of s.fleets as GameState['fleets']) {
    if (!playerIds.has(f.ownerId) || !planetIds.has(f.originId) || !planetIds.has(f.destinationId)) errors.push('fleet references unknown entity');
    if (!isInt(f.ships, 1) || !isInt(f.arrivalTurn, 1)) errors.push('invalid fleet');
  }
  for (const o of [...(s.pendingOrders as GameState['pendingOrders']), ...(s.standingOrders as GameState['standingOrders'])]) {
    if (!playerIds.has(o.ownerId) || !planetIds.has(o.originId) || !planetIds.has(o.destinationId)) errors.push('order references unknown entity');
    if (!isInt(o.ships, 1)) errors.push('invalid order');
  }
  return Array.from(new Set(errors));
}

export function isGameExport(raw: unknown): raw is GameExport {
  return !!raw && typeof raw === 'object' && (raw as GameExport).format === 'hyperlane-game-export';
}

export function isBackupExport(raw: unknown): raw is BackupExport {
  return !!raw && typeof raw === 'object' && (raw as BackupExport).format === 'hyperlane-backup';
}

export function validateRecord(raw: unknown): raw is CompletedGameRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as CompletedGameRecord;
  return isStr(r.gameId) && typeof r.name === 'string' && Array.isArray(r.humans) && isInt(r.turns) && typeof r.aiOnly === 'boolean';
}

export function sanitizeSettings(raw: unknown): AppSettings {
  const out = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}
