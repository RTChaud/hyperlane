/**
 * Combat mathematics. Isolated so the multi-faction formula can be revised later.
 *
 * Strength is kept as an integer "strength x 100" (ships * score) so that
 * comparisons are exact. Effective strength = ships * score / 100.
 */
import { COMBAT_UPSET_PROBABILITY } from './config';

export interface CombatParticipant {
  /** Stable key (player id, or "neutral"). Sorting by key removes storage-order effects. */
  key: string;
  ships: number;
  /** Sum of ships * score for this participant. */
  power: number;
}

export interface BattleOutcome {
  winnerKey: string;
  survivors: number;
  /** True when the winner was not a favourite. */
  upset: boolean;
  /** True when the winner shared the top strength with others. */
  tie: boolean;
  /** True when no random draw was used. */
  automatic: boolean;
  probabilities: Record<string, number>;
  /** Ships destroyed by each participant (for statistics). */
  kills: Record<string, number>;
  /** Ships lost by each participant. */
  losses: Record<string, number>;
}

export function effectiveStrength(ships: number, score: number): number {
  return (ships * score) / 100;
}

function sorted(parts: CombatParticipant[]): CombatParticipant[] {
  return parts.filter((p) => p.ships > 0).slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Victory probabilities for any number of participants. */
export function victoryProbabilities(
  participants: CombatParticipant[],
  upset: number = COMBAT_UPSET_PROBABILITY,
): Record<string, number> {
  const parts = sorted(participants);
  const out: Record<string, number> = {};
  if (parts.length === 0) return out;
  if (parts.length === 1) {
    out[parts[0].key] = 1;
    return out;
  }
  const top = Math.max(...parts.map((p) => p.power));
  const favourites = parts.filter((p) => p.power === top);
  const others = parts.filter((p) => p.power !== top);
  if (others.length === 0) {
    for (const p of parts) out[p.key] = 1 / parts.length;
    return out;
  }
  const favShare = (1 - upset) / favourites.length;
  for (const p of favourites) out[p.key] = favShare;
  const othersPower = others.reduce((s, p) => s + p.power, 0);
  for (const p of others) out[p.key] = othersPower > 0 ? (upset * p.power) / othersPower : upset / others.length;
  return out;
}

/**
 * Survivors when a unique favourite wins: remaining strength converted back to
 * ships with the winner's weighted coefficient, clamped to [1, committed].
 */
export function favouriteSurvivors(winnerShips: number, winnerPower: number, opposingPower: number): number {
  if (winnerShips <= 0) return 0;
  if (winnerPower <= 0) return 1;
  const raw = Math.floor((winnerShips * (winnerPower - opposingPower)) / winnerPower);
  return Math.min(winnerShips, Math.max(1, raw));
}

/** Resolve a battle with a single random draw in [0, 1). */
export function resolveBattle(participants: CombatParticipant[], draw: () => number): BattleOutcome {
  const parts = sorted(participants);
  const kills: Record<string, number> = {};
  const losses: Record<string, number> = {};
  for (const p of participants) {
    kills[p.key] = 0;
    losses[p.key] = 0;
  }
  if (parts.length === 0) throw new Error('Battle requires at least one participant with ships');

  if (parts.length === 1) {
    const only = parts[0];
    return {
      winnerKey: only.key,
      survivors: only.ships,
      upset: false,
      tie: false,
      automatic: true,
      probabilities: { [only.key]: 1 },
      kills,
      losses,
    };
  }

  const probabilities = victoryProbabilities(parts);
  const roll = draw();
  let acc = 0;
  let winner = parts[parts.length - 1];
  for (const p of parts) {
    acc += probabilities[p.key];
    if (roll < acc) {
      winner = p;
      break;
    }
  }

  const top = Math.max(...parts.map((p) => p.power));
  const favourites = parts.filter((p) => p.power === top);
  const uniqueFavouriteWon = favourites.length === 1 && favourites[0].key === winner.key;
  const tie = winner.power === top && favourites.length > 1;
  const upset = winner.power !== top;
  const opposingPower = parts.filter((p) => p.key !== winner.key).reduce((s, p) => s + p.power, 0);
  const survivors = uniqueFavouriteWon ? favouriteSurvivors(winner.ships, winner.power, opposingPower) : 1;

  // Losses and kills.
  const losers = parts.filter((p) => p.key !== winner.key);
  const winnerLoss = winner.ships - survivors;
  losses[winner.key] = winnerLoss;
  for (const l of losers) losses[l.key] = l.ships;
  kills[winner.key] = losers.reduce((s, l) => s + l.ships, 0);
  distributeProportionally(winnerLoss, losers).forEach((v, i) => {
    kills[losers[i].key] = v;
  });

  return { winnerKey: winner.key, survivors, upset, tie, automatic: false, probabilities, kills, losses };
}

/** Largest-remainder split of an integer total by participant power. */
function distributeProportionally(total: number, parts: CombatParticipant[]): number[] {
  if (parts.length === 0) return [];
  const sum = parts.reduce((s, p) => s + p.power, 0);
  const raw = parts.map((p) => (sum > 0 ? (total * p.power) / sum : total / parts.length));
  const base = raw.map(Math.floor);
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    base[o.i] += 1;
    rest -= 1;
  }
  return base;
}

/** Two-sided analysis used by the combat calculator (no randomness consumed). */
export interface TwoSidedAnalysis {
  attackStrength: number;
  defenceStrength: number;
  favourite: 'attacker' | 'defender' | 'even' | 'none';
  attackerWinProbability: number;
  defenderWinProbability: number;
  survivorsIfFavouriteWins: number;
  survivorsIfUpset: number;
  minShipsToBeFavourite: number;
}

export function analyseTwoSided(attackShips: number, attack: number, defendShips: number, defence: number): TwoSidedAnalysis {
  const aPow = attackShips * attack;
  const dPow = defendShips * defence;
  const minShips = minShipsToBeFavourite(defendShips, defence, attack);
  const base = {
    attackStrength: aPow / 100,
    defenceStrength: dPow / 100,
    minShipsToBeFavourite: minShips,
  };
  if (attackShips <= 0 && defendShips <= 0) {
    return { ...base, favourite: 'none', attackerWinProbability: 0, defenderWinProbability: 0, survivorsIfFavouriteWins: 0, survivorsIfUpset: 0 };
  }
  if (defendShips <= 0) {
    return { ...base, favourite: 'attacker', attackerWinProbability: 1, defenderWinProbability: 0, survivorsIfFavouriteWins: attackShips, survivorsIfUpset: 0 };
  }
  if (attackShips <= 0) {
    return { ...base, favourite: 'defender', attackerWinProbability: 0, defenderWinProbability: 1, survivorsIfFavouriteWins: defendShips, survivorsIfUpset: 0 };
  }
  const probs = victoryProbabilities([
    { key: 'a', ships: attackShips, power: aPow },
    { key: 'd', ships: defendShips, power: dPow },
  ]);
  if (aPow === dPow) {
    return { ...base, favourite: 'even', attackerWinProbability: probs.a, defenderWinProbability: probs.d, survivorsIfFavouriteWins: 1, survivorsIfUpset: 1 };
  }
  const attackerFav = aPow > dPow;
  return {
    ...base,
    favourite: attackerFav ? 'attacker' : 'defender',
    attackerWinProbability: probs.a,
    defenderWinProbability: probs.d,
    survivorsIfFavouriteWins: attackerFav ? favouriteSurvivors(attackShips, aPow, dPow) : favouriteSurvivors(defendShips, dPow, aPow),
    survivorsIfUpset: 1,
  };
}

/** Smallest ship count giving strictly greater strength than the defender. */
export function minShipsToBeFavourite(defendShips: number, defence: number, attack: number): number {
  if (attack <= 0) return Infinity;
  const dPow = Math.max(0, defendShips) * defence;
  return Math.floor(dPow / attack) + 1;
}
