/**
 * Saved games, completed game records, settings and backups.
 */
import { SAVE_VERSION } from '../engine/config';
import { buildCompletedRecord } from '../engine/career';
import { uniqueId } from '../engine/ids';
import {
  DEFAULT_SETTINGS,
  isBackupExport,
  isGameExport,
  migrateGame,
  sanitizeSettings,
  validateRecord,
  type AppSettings,
  type BackupExport,
  type CompletedGameRecord,
  type GameExport,
} from '../engine/save';
import { activePlayers } from '../engine/state';
import type { GameState } from '../engine/types';
import type { SaveRecord, SaveSummary, StorageBackend } from './backend';

export function summarize(state: GameState): SaveSummary {
  return {
    turn: state.turn,
    players: state.players.length,
    remaining: activePlayers(state).length,
    planets: state.planets.length,
    status: state.phase === 'finished' ? 'Finished' : 'In progress',
    humans: state.players.filter((p) => p.isHuman).length,
  };
}

export interface ImportReport {
  gamesAdded: number;
  gamesRenamed: number;
  recordsAdded: number;
  recordsSkipped: number;
}

export class Repository {
  private queues = new Map<string, Promise<unknown>>();

  constructor(private backend: StorageBackend) {}

  /** Serialise writes per game; older revisions never overwrite newer ones. */
  saveGame(state: GameState): Promise<boolean> {
    const record: SaveRecord = {
      id: state.id,
      name: state.name,
      revision: state.revision,
      updatedAt: state.updatedAt,
      summary: summarize(state),
      state,
    };
    const prev = this.queues.get(state.id) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(() => this.backend.putGameIfNewer(record));
    this.queues.set(state.id, next);
    return next.then(async (written) => {
      await this.backend.put('meta', 'lastGameId', state.id);
      return written;
    });
  }

  /** Wait for every pending write. */
  async flush(): Promise<void> {
    await Promise.allSettled(Array.from(this.queues.values()));
  }

  async loadGame(id: string): Promise<GameState | null> {
    const rec = await this.backend.get<SaveRecord>('games', id);
    if (!rec) return null;
    const m = migrateGame(rec.state);
    return m.ok ? m.state : null;
  }

  async listGames(): Promise<SaveRecord[]> {
    const all = await this.backend.getAll<SaveRecord>('games');
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteGame(id: string): Promise<void> {
    await this.queues.get(id)?.catch(() => undefined);
    await this.backend.delete('games', id);
    if ((await this.backend.get<string>('meta', 'lastGameId')) === id) await this.backend.delete('meta', 'lastGameId');
  }

  async renameGame(id: string, name: string): Promise<GameState | null> {
    const state = await this.loadGame(id);
    if (!state) return null;
    const next = structuredClone(state);
    next.name = name.trim() || state.name;
    next.revision += 1;
    next.updatedAt = Date.now();
    await this.saveGame(next);
    return next;
  }

  async duplicateGame(id: string, name?: string): Promise<GameState | null> {
    const state = await this.loadGame(id);
    if (!state) return null;
    return this.saveCopy(state, name ?? `${state.name} copy`);
  }

  /** Independent copy with a new id (used by Duplicate and Save As). */
  async saveCopy(state: GameState, name: string): Promise<GameState> {
    const copy = structuredClone(state);
    copy.id = uniqueId('game');
    copy.name = name.trim() || `${state.name} copy`;
    copy.revision = 1;
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    await this.saveGame(copy);
    return copy;
  }

  /** Most recently played unfinished game. */
  async continueCandidate(): Promise<SaveRecord | null> {
    const games = await this.listGames();
    const last = await this.backend.get<string>('meta', 'lastGameId');
    const unfinished = games.filter((g) => g.state.phase !== 'finished');
    return unfinished.find((g) => g.id === last) ?? unfinished[0] ?? null;
  }

  // ------------------------------------------------------------ settings and names

  async getSettings(): Promise<AppSettings> {
    return sanitizeSettings(await this.backend.get('meta', 'settings'));
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.backend.put('meta', 'settings', sanitizeSettings(settings));
  }

  async peekGameName(): Promise<string> {
    const n = ((await this.backend.get<number>('meta', 'gameCounter')) ?? 0) + 1;
    return `Hyperlane ${String(n).padStart(3, '0')}`;
  }

  async consumeGameName(): Promise<void> {
    const n = ((await this.backend.get<number>('meta', 'gameCounter')) ?? 0) + 1;
    await this.backend.put('meta', 'gameCounter', n);
  }

  // ------------------------------------------------------------ career

  /** Record a finished game once. Returns true when newly recorded. */
  async recordCompletedGame(state: GameState): Promise<boolean> {
    if (state.careerRecorded) return false;
    const record = buildCompletedRecord(state);
    if (!record) return false;
    return this.backend.putIfAbsent('records', record.gameId, record);
  }

  async listRecords(): Promise<CompletedGameRecord[]> {
    const all = await this.backend.getAll<CompletedGameRecord>('records');
    return all.sort((a, b) => b.completedAt - a.completedAt);
  }

  async resetCareer(): Promise<void> {
    await this.backend.clear('records');
  }

  // ------------------------------------------------------------ import / export

  async exportGame(id: string): Promise<GameExport | null> {
    const game = await this.loadGame(id);
    if (!game) return null;
    return { format: 'hyperlane-game-export', saveVersion: SAVE_VERSION, exportedAt: Date.now(), game };
  }

  async exportAll(): Promise<BackupExport> {
    await this.flush();
    const games = (await this.backend.getAll<SaveRecord>('games')).map((r) => r.state);
    return {
      format: 'hyperlane-backup',
      saveVersion: SAVE_VERSION,
      exportedAt: Date.now(),
      games,
      records: await this.backend.getAll<CompletedGameRecord>('records'),
      settings: await this.getSettings(),
      gameCounter: (await this.backend.get<number>('meta', 'gameCounter')) ?? 0,
    };
  }

  /** Import a single game or a full backup. Everything is validated before anything is written. */
  async importData(raw: unknown): Promise<{ ok: true; report: ImportReport } | { ok: false; error: string }> {
    let games: GameState[] = [];
    let records: CompletedGameRecord[] = [];
    let settings: AppSettings | null = null;
    let counter = 0;
    if (isGameExport(raw)) {
      const m = migrateGame(raw.game);
      if (!m.ok) return { ok: false, error: m.error };
      games = [m.state];
    } else if (isBackupExport(raw)) {
      if (typeof raw.saveVersion !== 'number' || raw.saveVersion > SAVE_VERSION) return { ok: false, error: 'This backup was made by a newer version of Hyperlane.' };
      if (!Array.isArray(raw.games) || !Array.isArray(raw.records)) return { ok: false, error: 'The backup file is incomplete.' };
      for (const g of raw.games) {
        const m = migrateGame(g);
        if (!m.ok) return { ok: false, error: m.error };
        games.push(m.state);
      }
      for (const r of raw.records) {
        if (!validateRecord(r)) return { ok: false, error: 'The backup contains an invalid game record.' };
        records.push(r);
      }
      settings = sanitizeSettings(raw.settings);
      counter = typeof raw.gameCounter === 'number' ? raw.gameCounter : 0;
    } else {
      return { ok: false, error: 'This file is not a Hyperlane save or backup.' };
    }

    const report: ImportReport = { gamesAdded: 0, gamesRenamed: 0, recordsAdded: 0, recordsSkipped: 0 };
    const existing = new Map((await this.backend.getAll<SaveRecord>('games')).map((r) => [r.id, r]));
    for (const g of games) {
      const clash = existing.get(g.id);
      let state = g;
      if (clash) {
        // Never overwrite: identical revisions are skipped, others become an independent copy.
        if (clash.revision === g.revision && JSON.stringify(clash.state) === JSON.stringify(g)) continue;
        state = structuredClone(g);
        state.id = uniqueId('game');
        state.name = `${g.name} (imported)`;
        report.gamesRenamed += 1;
      }
      await this.backend.putGameIfNewer({ id: state.id, name: state.name, revision: state.revision, updatedAt: state.updatedAt, summary: summarize(state), state });
      existing.set(state.id, { id: state.id } as SaveRecord);
      report.gamesAdded += 1;
    }
    for (const r of records) {
      if (await this.backend.putIfAbsent('records', r.gameId, r)) report.recordsAdded += 1;
      else report.recordsSkipped += 1;
    }
    if (settings) await this.saveSettings(settings);
    const current = (await this.backend.get<number>('meta', 'gameCounter')) ?? 0;
    if (counter > current) await this.backend.put('meta', 'gameCounter', counter);
    return { ok: true, report };
  }
}

export { DEFAULT_SETTINGS };
