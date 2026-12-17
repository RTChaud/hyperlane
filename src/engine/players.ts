import { PLAYER_LIMITS } from './config';
import { PLAYER_COLORS, type PlayerColor } from './data/colors';
import { SPECIES } from './data/species';
import type { Difficulty, PlayerSetup, PlayerStats } from './types';

let setupCounter = 0;
function setupId(): string {
  setupCounter += 1;
  return `p${Date.now().toString(36)}${setupCounter.toString(36)}`;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function freeSpecies(setups: PlayerSetup[], random: () => number): string {
  const used = new Set(setups.map((s) => s.species));
  const free = SPECIES.filter((s) => !used.has(s));
  return free.length ? shuffled(free, random)[0] : `Faction ${setups.length + 1}`;
}

export function freeColor(setups: PlayerSetup[]): PlayerColor {
  const used = new Set(setups.map((s) => s.color));
  return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0];
}

export function makePlayerSetup(existing: PlayerSetup[], isHuman: boolean, random: () => number, difficulty: Difficulty = 'normal'): PlayerSetup {
  const species = freeSpecies(existing, random);
  return { id: setupId(), name: species, species, isHuman, difficulty, color: freeColor(existing) };
}

/** Default line-up: one human (orange) and the rest AI on Normal, with unique random species. */
export function defaultPlayerSetups(count: number = PLAYER_LIMITS.default, random: () => number = Math.random): PlayerSetup[] {
  const setups: PlayerSetup[] = [];
  for (let i = 0; i < count; i++) setups.push(makePlayerSetup(setups, i < PLAYER_LIMITS.defaultHumans, random));
  return setups;
}

export interface SetupIssue {
  playerId: string | null;
  message: string;
}

export function validatePlayerSetups(setups: PlayerSetup[]): SetupIssue[] {
  const issues: SetupIssue[] = [];
  if (setups.length < PLAYER_LIMITS.min || setups.length > PLAYER_LIMITS.max) {
    issues.push({ playerId: null, message: `Choose between ${PLAYER_LIMITS.min} and ${PLAYER_LIMITS.max} players.` });
  }
  const colors = new Set<string>();
  const names = new Set<string>();
  for (const s of setups) {
    if (!s.name.trim()) issues.push({ playerId: s.id, message: 'Every player needs a name.' });
    if (colors.has(s.color)) issues.push({ playerId: s.id, message: 'Each player needs a different colour.' });
    const key = s.name.trim().toLowerCase();
    if (names.has(key)) issues.push({ playerId: s.id, message: `The name "${s.name.trim()}" is used twice.` });
    colors.add(s.color);
    names.add(key);
  }
  return issues;
}

export function emptyStats(): PlayerStats {
  return {
    shipsProduced: 0,
    shipsDestroyed: 0,
    shipsLost: 0,
    planetsConquered: 0,
    planetsLost: 0,
    battlesWon: 0,
    battlesLost: 0,
    successfulAttacks: 0,
    failedAttacks: 0,
    successfulDefences: 0,
    failedDefences: 0,
    fleetsDeployed: 0,
  };
}
