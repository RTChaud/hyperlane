import { GALAXY_LIMITS, GENERATION, NEUTRAL_PLANET, PLAYER_LIMITS, RECOMMENDED_GALAXY, STARTING_PLANET } from './config';
import { PLANET_DEFINITIONS } from './data/planets';
import { distance, type Point } from './distance';
import { Rng } from './rng';

export interface GalaxyParams {
  width: number;
  height: number;
  planetCount: number;
  playerCount: number;
  balanced: boolean;
  seed: string;
}

export interface GeneratedPlanet {
  id: string;
  name: string;
  x: number;
  y: number;
  ships: number;
  production: number;
  attack: number;
  defence: number;
  /** Player slot (0-based) starting here, or null for neutral planets. */
  startSlot: number | null;
}

export interface GeneratedGalaxy {
  params: GalaxyParams;
  planets: GeneratedPlanet[];
}

export type GalaxyField = 'width' | 'height' | 'planets' | 'players';

export interface GalaxyIssue {
  field: GalaxyField;
  message: string;
}

export function recommendedGalaxy(playerCount: number) {
  const clamped = Math.min(PLAYER_LIMITS.max, Math.max(PLAYER_LIMITS.min, playerCount));
  return { ...RECOMMENDED_GALAXY[clamped] };
}

/** Maximum planets a grid can hold while respecting spacing and margins. */
export function galaxyCapacity(width: number, height: number): number {
  const m = GALAXY_LIMITS.boundaryMargin;
  const cols = width - 2 * m;
  const rows = height - 2 * m;
  if (cols <= 0 || rows <= 0) return 0;
  const step = Math.ceil(GALAXY_LIMITS.minPlanetDistance);
  return Math.ceil(cols / step) * Math.ceil(rows / step);
}

export function validateGalaxyParams(p: Omit<GalaxyParams, 'seed' | 'balanced'>): GalaxyIssue[] {
  const issues: GalaxyIssue[] = [];
  const L = GALAXY_LIMITS;
  const isInt = (n: number) => Number.isInteger(n);
  if (!isInt(p.playerCount) || p.playerCount < PLAYER_LIMITS.min || p.playerCount > PLAYER_LIMITS.max) {
    issues.push({ field: 'players', message: `Players must be between ${PLAYER_LIMITS.min} and ${PLAYER_LIMITS.max}.` });
  }
  if (!isInt(p.width) || p.width < L.minWidth || p.width > L.maxWidth) {
    issues.push({ field: 'width', message: `Width must be between ${L.minWidth} and ${L.maxWidth}.` });
  }
  if (!isInt(p.height) || p.height < L.minHeight || p.height > L.maxHeight) {
    issues.push({ field: 'height', message: `Height must be between ${L.minHeight} and ${L.maxHeight}.` });
  }
  const maxPlanets = Math.min(L.maxPlanets, PLANET_DEFINITIONS.length);
  if (!isInt(p.planetCount) || p.planetCount < p.playerCount || p.planetCount > maxPlanets) {
    issues.push({
      field: 'planets',
      message: `Planets must be between ${Math.max(p.playerCount, 1)} (number of players) and ${maxPlanets}.`,
    });
  }
  if (issues.length === 0) {
    const cap = galaxyCapacity(p.width, p.height);
    if (p.planetCount > cap) {
      issues.push({
        field: 'planets',
        message: `A ${p.width} × ${p.height} galaxy fits at most ${cap} spaced planets. Increase width or height, or reduce planets to ${cap}.`,
      });
    }
  }
  return issues;
}

type GenResult = { ok: true; galaxy: GeneratedGalaxy } | { ok: false; issue: GalaxyIssue };

export function generateGalaxy(params: GalaxyParams): GenResult {
  const issues = validateGalaxyParams(params);
  if (issues.length) return { ok: false, issue: issues[0] };

  const rng = Rng.fromSeed(`galaxy:${params.seed}:${params.width}x${params.height}:${params.planetCount}:${params.playerCount}`);
  const attempts = params.balanced ? GENERATION.layoutAttempts : 1;

  let best: { planets: GeneratedPlanet[]; score: number } | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const positions = placePositions(params, rng);
    const stats = positions.map(() => neutralStats(rng));
    const selection = params.balanced
      ? chooseBalancedStarts(positions, stats, params, rng)
      : chooseRandomStarts(positions, params.playerCount, rng);
    if (!best || selection.score > best.score) {
      best = { planets: buildPlanets(positions, stats, selection.starts, rng), score: selection.score };
    }
  }
  if (!best) return { ok: false, issue: { field: 'planets', message: 'Galaxy generation failed. Try different settings.' } };
  return { ok: true, galaxy: { params: { ...params }, planets: best.planets } };
}

interface Stats {
  ships: number;
  production: number;
  attack: number;
  defence: number;
}

function neutralStats(rng: Rng): Stats {
  const N = NEUTRAL_PLANET;
  return {
    ships: rng.int(N.ships[0], N.ships[1]),
    production: rng.int(N.production[0], N.production[1]),
    attack: rng.int(N.attack[0], N.attack[1]),
    defence: rng.int(N.defence[0], N.defence[1]),
  };
}

function innerCells(width: number, height: number): Point[] {
  const m = GALAXY_LIMITS.boundaryMargin;
  const cells: Point[] = [];
  for (let y = m; y <= height - 1 - m; y++) {
    for (let x = m; x <= width - 1 - m; x++) cells.push({ x, y });
  }
  return cells;
}

/** Best-candidate sampling: spreads planets evenly without clustering. Bounded work, never loops forever. */
function placePositions(params: GalaxyParams, rng: Rng): Point[] {
  const cells = innerCells(params.width, params.height);
  const minD = GALAXY_LIMITS.minPlanetDistance;
  const placed: Point[] = [];
  const minDistTo = (p: Point) => {
    let d = Infinity;
    for (const q of placed) d = Math.min(d, distance(p, q));
    return d;
  };
  for (let i = 0; i < params.planetCount; i++) {
    let bestCell: Point | null = null;
    let bestD = -1;
    for (let k = 0; k < GENERATION.candidatesPerPlanet; k++) {
      const c = cells[rng.int(0, cells.length - 1)];
      const d = minDistTo(c);
      if (d >= minD && d > bestD) {
        bestD = d;
        bestCell = c;
      }
    }
    if (!bestCell) {
      // Exhaustive fallback over every valid cell.
      const valid = cells.filter((c) => minDistTo(c) >= minD);
      if (valid.length === 0) return latticePositions(params, rng);
      let bd = -1;
      for (const c of valid) {
        const d = minDistTo(c);
        if (d > bd) {
          bd = d;
          bestCell = c;
        }
      }
    }
    placed.push(bestCell as Point);
  }
  return placed;
}

/** Guaranteed placement on a spaced lattice (used only for very tight galaxies). */
function latticePositions(params: GalaxyParams, rng: Rng): Point[] {
  const m = GALAXY_LIMITS.boundaryMargin;
  const step = Math.ceil(GALAXY_LIMITS.minPlanetDistance);
  const points: Point[] = [];
  for (let y = m; y <= params.height - 1 - m; y += step) {
    for (let x = m; x <= params.width - 1 - m; x += step) points.push({ x, y });
  }
  return rng.shuffle(points).slice(0, params.planetCount);
}

function planetValue(s: Stats): number {
  const strength = (s.ships * s.defence) / 100;
  return (s.production * 10) / (10 + strength);
}

interface StartSelection {
  starts: number[];
  score: number;
}

function chooseRandomStarts(positions: Point[], count: number, rng: Rng): StartSelection {
  return { starts: rng.shuffle(positions.map((_, i) => i)).slice(0, count), score: 0 };
}

function chooseBalancedStarts(positions: Point[], stats: Stats[], params: GalaxyParams, rng: Rng): StartSelection {
  const n = positions.length;
  const m = GALAXY_LIMITS.boundaryMargin;
  const area = (params.width - 2 * m) * (params.height - 2 * m);
  const spacing = Math.sqrt(area / n);
  const falloff = GENERATION.opportunityFalloff * spacing;
  const dist: number[][] = positions.map((a) => positions.map((b) => distance(a, b)));
  const values = stats.map(planetValue);

  let best: StartSelection = { starts: [], score: -Infinity };
  for (let trial = 0; trial < GENERATION.startSelectionTrials; trial++) {
    const chosen: number[] = [rng.int(0, n - 1)];
    while (chosen.length < params.playerCount) {
      const ranked = positions
        .map((_, i) => i)
        .filter((i) => !chosen.includes(i))
        .map((i) => ({ i, d: Math.min(...chosen.map((c) => dist[i][c])) }))
        .sort((a, b) => b.d - a.d);
      const top = ranked.slice(0, Math.min(3, ranked.length));
      chosen.push(top[rng.int(0, top.length - 1)].i);
    }
    let minPair = Infinity;
    for (let a = 0; a < chosen.length; a++) {
      for (let b = a + 1; b < chosen.length; b++) minPair = Math.min(minPair, dist[chosen[a]][chosen[b]]);
    }
    const opportunity = chosen.map((s) => {
      let total = 0;
      let nearest = Infinity;
      for (let j = 0; j < n; j++) {
        if (chosen.includes(j)) continue;
        const d = dist[s][j];
        nearest = Math.min(nearest, d);
        // Planets nearer to a rival start count less.
        const rivalD = Math.min(...chosen.filter((c) => c !== s).map((c) => dist[c][j]));
        const share = d <= rivalD ? 1 : 0.35;
        total += values[j] * share * Math.exp(-d / falloff);
      }
      return { total, nearest };
    });
    const totals = opportunity.map((o) => o.total);
    const mean = totals.reduce((a, b) => a + b, 0) / totals.length || 1;
    const imbalance = (Math.max(...totals) - Math.min(...totals)) / mean;
    const nearestList = opportunity.map((o) => o.nearest);
    const isolation = Math.max(0, Math.max(...nearestList) / spacing - 1.6) + (Math.max(...nearestList) - Math.min(...nearestList)) / spacing * 0.4;
    const score = minPair / spacing - GENERATION.fairnessWeight * imbalance - isolation;
    if (score > best.score) best = { starts: chosen.slice(), score };
  }
  return best;
}

function buildPlanets(positions: Point[], stats: Stats[], starts: number[], rng: Rng): GeneratedPlanet[] {
  const names = rng.shuffle(PLANET_DEFINITIONS.map((d) => d.name)).slice(0, positions.length);
  const slotOrder = rng.shuffle(starts.map((_, slot) => slot));
  return positions.map((p, i) => {
    const startIndex = starts.indexOf(i);
    const isStart = startIndex >= 0;
    const s = isStart ? { ...STARTING_PLANET } : stats[i];
    return {
      id: `pl${i.toString(36)}`,
      name: names[i],
      x: p.x,
      y: p.y,
      ships: s.ships,
      production: s.production,
      attack: s.attack,
      defence: s.defence,
      startSlot: isStart ? slotOrder[startIndex] : null,
    };
  });
}
