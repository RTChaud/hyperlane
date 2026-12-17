import { issueOrder } from '../fleets';
import { buildView } from '../intel';
import { draft, playerById } from '../state';
import { commitTurn } from '../turn';
import type { GameState, PlayerId } from '../types';
import { decideTurn } from './ai';

/**
 * Plan and commit one AI player's turn. The AI only ever receives the
 * restricted view for its own player id; orders go through the same
 * validation as human orders.
 */
export function runAiPlanning(state: GameState, playerId: PlayerId): GameState {
  const player = playerById(state, playerId);
  if (!player || player.isHuman || player.status !== 'active' || state.committed.includes(playerId)) return state;
  const view = buildView(state, playerId);
  const decision = decideTurn(view, player.difficulty, state.aiMemory[playerId], state.rng.ai);
  const s = draft(state);
  for (const o of decision.orders) {
    // Same validation as human orders, applied to the working copy.
    const r = issueOrder(s, playerId, o.originId, o.destinationId, o.ships, { inPlace: true });
    if (!r.ok) continue;
  }
  s.aiMemory[playerId] = decision.memory;
  s.rng.ai = decision.rng;
  const committed = commitTurn(s, playerId);
  return committed.ok ? committed.state : s;
}
