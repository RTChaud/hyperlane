/**
 * Central game configuration and balancing parameters.
 * Every numerical rule used by the engine lives here.
 */

export const SAVE_VERSION = 1;

/** Probability that the mathematically weaker side wins a battle. */
export const COMBAT_UPSET_PROBABILITY = 0.05;

export const PLAYER_LIMITS = {
  min: 2,
  max: 6,
  default: 4,
  defaultHumans: 1,
} as const;

export interface GalaxyRecommendation {
  width: number;
  height: number;
  planets: number;
}

/** Suggested galaxy settings per player count. */
export const RECOMMENDED_GALAXY: Record<number, GalaxyRecommendation> = {
  2: { width: 10, height: 15, planets: 10 },
  3: { width: 12, height: 18, planets: 15 },
  4: { width: 14, height: 21, planets: 20 },
  5: { width: 16, height: 24, planets: 25 },
  6: { width: 18, height: 27, planets: 30 },
};

export const GALAXY_LIMITS = {
  minWidth: 6,
  maxWidth: 40,
  minHeight: 6,
  maxHeight: 40,
  maxPlanets: 30,
  /** Planets are never placed on the outermost grid lines. */
  boundaryMargin: 1,
  /** Minimum Euclidean distance between two planets. */
  minPlanetDistance: 2,
} as const;

export const GENERATION = {
  /** Candidates sampled per planet by the best-candidate algorithm. */
  candidatesPerPlanet: 30,
  /** Complete layouts tried when balancing starting positions. */
  layoutAttempts: 14,
  /** Starting-position selections tried per layout. */
  startSelectionTrials: 120,
  /** Weight of opportunity imbalance when scoring start selections. */
  fairnessWeight: 2.2,
  /** Distance falloff (in multiples of planet spacing) when valuing nearby neutrals. */
  opportunityFalloff: 1.6,
} as const;

export const STARTING_PLANET = {
  ships: 50,
  production: 10,
  attack: 70,
  defence: 70,
} as const;

export const NEUTRAL_PLANET = {
  ships: [5, 40] as const,
  production: [1, 10] as const,
  attack: [40, 90] as const,
  defence: [40, 90] as const,
};

export const FLEET_SPEED = {
  default: 2,
  min: 1,
  max: 5,
} as const;

export const TURN_LIMIT = {
  min: 1,
  max: 999,
  suggested: 50,
} as const;

export const DEFAULT_RULES = {
  fogOfWar: true,
  fleetSpeed: FLEET_SPEED.default,
  turnLimit: null as number | null,
  balancedStarts: true,
};

/** AI tuning. Difficulty differences come only from decision quality. */
export const AI_TUNING = {
  easy: {
    attackMargin: 1.25,
    reserveFraction: 0.3,
    maxReserveFraction: 0.5,
    threatReserveFactor: 0,
    forecast: false,
    randomness: 0.6,
    maxNewTargetsPerTurn: 2,
    enemyAttackChance: 0.25,
    scoutChance: 0,
    reinforce: false,
    coordinate: false,
    rearToFront: false,
    horizon: 12,
    unknownNeutralShips: 30,
    stagingShare: 0.4,
    stagingInterval: 3,
  },
  normal: {
    attackMargin: 1.18,
    reserveFraction: 0.1,
    maxReserveFraction: 0.6,
    threatReserveFactor: 0.55,
    forecast: true,
    randomness: 0.15,
    maxNewTargetsPerTurn: 4,
    enemyAttackChance: 1,
    scoutChance: 0.2,
    reinforce: true,
    coordinate: true,
    rearToFront: false,
    horizon: 22,
    unknownNeutralShips: 26,
    stagingShare: 0.5,
    stagingInterval: 2,
  },
  hard: {
    attackMargin: 1.16,
    reserveFraction: 0.05,
    maxReserveFraction: 0.5,
    threatReserveFactor: 0.7,
    forecast: true,
    randomness: 0.04,
    maxNewTargetsPerTurn: 6,
    enemyAttackChance: 1,
    scoutChance: 0.35,
    reinforce: true,
    coordinate: true,
    rearToFront: true,
    horizon: 30,
    unknownNeutralShips: 24,
    stagingShare: 0.6,
    stagingInterval: 2,
  },
} as const;

export type AiTuning = (typeof AI_TUNING)[keyof typeof AI_TUNING];

/** Mean neutral defence used when a value is unknown. */
export const UNKNOWN_DEFENCE_ASSUMPTION = 65;
export const UNKNOWN_ATTACK_ASSUMPTION = 65;
export const UNKNOWN_PRODUCTION_ASSUMPTION = 5;
