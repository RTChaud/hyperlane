/**
 * Completed game records and career statistics.
 */
import type { CompletedGameRecord, HumanResult } from './save';
import type { GameState } from './types';

export function buildCompletedRecord(state: GameState, now = Date.now()): CompletedGameRecord | null {
  if (state.phase !== 'finished' || !state.result) return null;
  const result = state.result;
  const ais = state.players.filter((p) => !p.isHuman);
  const diffs = new Set(ais.map((p) => p.difficulty));
  const difficulty: CompletedGameRecord['difficulty'] = ais.length === 0 ? 'none' : diffs.size === 1 ? ais[0].difficulty : 'mixed';
  const humans: HumanResult[] = state.players
    .filter((p) => p.isHuman)
    .map((p) => {
      const s = state.stats[p.id];
      const res: HumanResult['result'] =
        result.outcome === 'victory' && result.winnerIds.includes(p.id)
          ? 'win'
          : result.outcome === 'draw' && (result.winnerIds.length === 0 || result.winnerIds.includes(p.id))
            ? 'draw'
            : 'loss';
      return {
        playerId: p.id,
        name: p.name,
        species: p.species,
        result: res,
        opponents: state.players.length - 1,
        planetsConquered: s.planetsConquered,
        planetsLost: s.planetsLost,
        shipsProduced: s.shipsProduced,
        shipsDestroyed: s.shipsDestroyed,
        shipsLost: s.shipsLost,
        battlesWon: s.battlesWon,
        battlesLost: s.battlesLost,
      };
    });
  return {
    gameId: state.id,
    name: state.name,
    completedAt: now,
    playerCount: state.players.length,
    width: state.galaxy.width,
    height: state.galaxy.height,
    planetCount: state.planets.length,
    difficulty,
    fogOfWar: state.rules.fogOfWar,
    turns: result.endedTurn - 1,
    winnerNames: result.winnerIds.map((id) => state.players.find((p) => p.id === id)?.name ?? ''),
    outcome: result.outcome,
    aiOnly: humans.length === 0,
    humans,
  };
}

export interface RateRow {
  key: string;
  games: number;
  wins: number;
  rate: number;
}

export interface CareerStats {
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  gamesDrawn: number;
  winPercentage: number;
  averageGameLength: number;
  fastestVictory: number | null;
  longestGame: number | null;
  planetsConquered: number;
  planetsLost: number;
  shipsProduced: number;
  shipsDestroyed: number;
  shipsLost: number;
  battlesWon: number;
  battlesLost: number;
  battleWinPercentage: number;
  favouriteSpecies: string | null;
  bySpecies: RateRow[];
  byDifficulty: RateRow[];
  byOpponents: RateRow[];
}

function rate(wins: number, games: number) {
  return games ? (wins / games) * 100 : 0;
}

/** Aggregate human results. Each human seat counts as one played game. AI-only games are excluded. */
export function computeCareer(records: CompletedGameRecord[]): CareerStats {
  const unique = new Map<string, CompletedGameRecord>();
  for (const r of records) if (!r.aiOnly) unique.set(r.gameId, r);
  const results: { r: CompletedGameRecord; h: HumanResult }[] = [];
  for (const r of unique.values()) for (const h of r.humans) results.push({ r, h });

  const wins = results.filter((x) => x.h.result === 'win');
  const sum = (f: (h: HumanResult) => number) => results.reduce((s, x) => s + f(x.h), 0);
  const games = Array.from(unique.values());
  const group = (keyOf: (x: { r: CompletedGameRecord; h: HumanResult }) => string): RateRow[] => {
    const map = new Map<string, { games: number; wins: number }>();
    for (const x of results) {
      const k = keyOf(x);
      const row = map.get(k) ?? { games: 0, wins: 0 };
      row.games += 1;
      if (x.h.result === 'win') row.wins += 1;
      map.set(k, row);
    }
    return Array.from(map.entries())
      .map(([key, v]) => ({ key, games: v.games, wins: v.wins, rate: rate(v.wins, v.games) }))
      .sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
  };
  const bySpecies = group((x) => x.h.species);
  const battlesWon = sum((h) => h.battlesWon);
  const battlesLost = sum((h) => h.battlesLost);
  return {
    gamesPlayed: results.length,
    gamesWon: wins.length,
    gamesLost: results.filter((x) => x.h.result === 'loss').length,
    gamesDrawn: results.filter((x) => x.h.result === 'draw').length,
    winPercentage: rate(wins.length, results.length),
    averageGameLength: games.length ? games.reduce((s, g) => s + g.turns, 0) / games.length : 0,
    fastestVictory: wins.length ? Math.min(...wins.map((x) => x.r.turns)) : null,
    longestGame: games.length ? Math.max(...games.map((g) => g.turns)) : null,
    planetsConquered: sum((h) => h.planetsConquered),
    planetsLost: sum((h) => h.planetsLost),
    shipsProduced: sum((h) => h.shipsProduced),
    shipsDestroyed: sum((h) => h.shipsDestroyed),
    shipsLost: sum((h) => h.shipsLost),
    battlesWon,
    battlesLost,
    battleWinPercentage: rate(battlesWon, battlesWon + battlesLost),
    favouriteSpecies: bySpecies.length ? bySpecies[0].key : null,
    bySpecies,
    byDifficulty: group((x) => x.r.difficulty),
    byOpponents: group((x) => String(x.h.opponents)),
  };
}
