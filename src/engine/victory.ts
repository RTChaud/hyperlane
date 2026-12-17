import { nextEntityId } from './ids';
import { activePlayers, shipsInTransit, shipsStationed, totalProduction } from './state';
import type { GameResult, GameState, RankingEntry } from './types';

/** Mutates a draft: eliminate players with no planets and no fleets. */
export function applyEliminations(state: GameState): string[] {
  const eliminated: string[] = [];
  for (const p of activePlayers(state)) {
    const planets = state.planets.some((pl) => pl.ownerId === p.id);
    const fleets = state.fleets.some((f) => f.ownerId === p.id);
    if (!planets && !fleets) {
      p.status = 'eliminated';
      p.eliminatedTurn = state.turn;
      state.standingOrders = state.standingOrders.filter((s) => s.ownerId !== p.id);
      state.pendingOrders = state.pendingOrders.filter((o) => o.ownerId !== p.id);
      eliminated.push(p.id);
      state.events.push({
        id: nextEntityId(state, 'e'),
        turn: state.turn,
        type: 'playerEliminated',
        recipientId: null,
        planetId: null,
        data: { playerId: p.id, playerName: p.name },
      });
    }
  }
  return eliminated;
}

export function computeRankings(state: GameState): RankingEntry[] {
  const rows = state.players.map((p) => ({
    playerId: p.id,
    planets: state.planets.filter((pl) => pl.ownerId === p.id).length,
    production: totalProduction(state, p.id),
    ships: shipsStationed(state, p.id) + shipsInTransit(state, p.id),
    status: p.status,
    eliminatedTurn: p.eliminatedTurn ?? 0,
    seat: p.seat,
  }));
  const active = rows.filter((r) => r.status === 'active');
  const out = rows.filter((r) => r.status !== 'active');
  active.sort((a, b) => b.planets - a.planets || b.production - a.production || b.ships - a.ships || a.seat - b.seat);
  out.sort((a, b) => b.eliminatedTurn - a.eliminatedTurn || a.seat - b.seat);
  const ranked: RankingEntry[] = [];
  let rank = 0;
  active.forEach((r, i) => {
    const prev = active[i - 1];
    if (!prev || prev.planets !== r.planets || prev.production !== r.production || prev.ships !== r.ships) rank = i + 1;
    ranked.push({ playerId: r.playerId, rank, planets: r.planets, production: r.production, ships: r.ships, status: r.status });
  });
  out.forEach((r, i) => {
    const prev = out[i - 1];
    if (!prev || prev.eliminatedTurn !== r.eliminatedTurn) rank = active.length + i + 1;
    ranked.push({ playerId: r.playerId, rank, planets: r.planets, production: r.production, ships: r.ships, status: r.status });
  });
  return ranked;
}

/** Determine whether the game has ended. Returns null while play continues. */
export function evaluateVictory(state: GameState): GameResult | null {
  const active = activePlayers(state);
  if (active.length === 0) {
    return { outcome: 'draw', winnerIds: [], reason: 'allEliminated', endedTurn: state.turn, rankings: computeRankings(state) };
  }
  if (active.length === 1) {
    return { outcome: 'victory', winnerIds: [active[0].id], reason: 'conquest', endedTurn: state.turn, rankings: computeRankings(state) };
  }
  const completedRounds = state.turn - 1;
  if (state.rules.turnLimit !== null && completedRounds >= state.rules.turnLimit) {
    const rankings = computeRankings(state);
    const top = rankings.filter((r) => r.rank === 1 && r.status === 'active').map((r) => r.playerId);
    return {
      outcome: top.length === 1 ? 'victory' : 'draw',
      winnerIds: top,
      reason: 'turnLimit',
      endedTurn: state.turn,
      rankings,
    };
  }
  return null;
}

/** Mutates a draft: finish the game with a result and per-player outcome events. */
export function finishGame(state: GameState, result: GameResult): void {
  state.phase = 'finished';
  state.result = result;
  state.pendingOrders = [];
  state.committed = [];
  for (const p of state.players) {
    const type = result.outcome === 'draw' && (result.winnerIds.length === 0 || result.winnerIds.includes(p.id))
      ? 'draw'
      : result.winnerIds.includes(p.id)
        ? 'victory'
        : 'defeat';
    state.events.push({
      id: nextEntityId(state, 'e'),
      turn: state.turn,
      type,
      recipientId: p.id,
      planetId: null,
      data: { reason: result.reason },
    });
  }
}
