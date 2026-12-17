import type { GameState } from '../engine/types';

export type StoreName = 'games' | 'records' | 'meta';

export interface SaveSummary {
  turn: number;
  players: number;
  remaining: number;
  planets: number;
  status: 'In progress' | 'Finished';
  humans: number;
}

export interface SaveRecord {
  id: string;
  name: string;
  revision: number;
  updatedAt: number;
  summary: SaveSummary;
  state: GameState;
}

/** Storage abstraction: IndexedDB in the browser, in-memory in tests. */
export interface StorageBackend {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  getAll<T>(store: StoreName): Promise<T[]>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
  /** Atomically write a game only if its revision is newer than the stored one. */
  putGameIfNewer(record: SaveRecord): Promise<boolean>;
  /** Atomically insert only when the key is absent. */
  putIfAbsent(store: StoreName, key: string, value: unknown): Promise<boolean>;
}

export class MemoryBackend implements StorageBackend {
  private data: Record<StoreName, Map<string, unknown>> = { games: new Map(), records: new Map(), meta: new Map() };

  async get<T>(store: StoreName, key: string) {
    const v = this.data[store].get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async getAll<T>(store: StoreName) {
    return Array.from(this.data[store].values()).map((v) => structuredClone(v) as T);
  }
  async put(store: StoreName, key: string, value: unknown) {
    this.data[store].set(key, structuredClone(value));
  }
  async delete(store: StoreName, key: string) {
    this.data[store].delete(key);
  }
  async clear(store: StoreName) {
    this.data[store].clear();
  }
  async putGameIfNewer(record: SaveRecord) {
    const existing = this.data.games.get(record.id) as SaveRecord | undefined;
    if (existing && existing.revision >= record.revision) return false;
    this.data.games.set(record.id, structuredClone(record));
    return true;
  }
  async putIfAbsent(store: StoreName, key: string, value: unknown) {
    if (this.data[store].has(key)) return false;
    this.data[store].set(key, structuredClone(value));
    return true;
  }
}
