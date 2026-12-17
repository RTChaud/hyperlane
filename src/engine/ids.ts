import { randomSeed } from './rng';

/** Globally unique id for games and records (not part of deterministic play). */
export function uniqueId(prefix: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID()}`;
  return `${prefix}_${randomSeed()}${randomSeed()}`;
}

/** Deterministic id generator stored inside a game state. */
export function nextEntityId(counter: { nextSeq: number }, prefix: string): string {
  const id = `${prefix}${counter.nextSeq.toString(36)}`;
  counter.nextSeq += 1;
  return id;
}
