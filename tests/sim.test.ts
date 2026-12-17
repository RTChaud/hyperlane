import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoCommitIdle, nextPlanner, resolveTurn, runAiPlanning, type GameState, type Difficulty } from '../src/engine';
import { newGame } from './helpers';

function invariants(s: GameState) {
  for (const p of s.planets) assert.ok(Number.isInteger(p.ships) && p.ships >= 0, `bad ships on ${p.name}: ${p.ships}`);
  for (const f of s.fleets) {
    assert.ok(Number.isInteger(f.ships) && f.ships > 0, 'bad fleet ships');
    assert.ok(f.arrivalTurn > s.turn - 1, 'stale fleet');
    assert.ok(s.planets.some((p) => p.id === f.destinationId));
  }
  const ids = new Set([...s.planets.map((p) => p.id), ...s.fleets.map((f) => f.id)]);
  assert.equal(ids.size, s.planets.length + s.fleets.length, 'duplicate ids');
}

export function playAiGame(seed: string, players: number, difficulty: Difficulty | Difficulty[], maxTurns = 400, rules = {}) {
  const dims: Record<number, [number, number, number]> = { 2: [10, 15, 10], 3: [12, 18, 15], 4: [14, 21, 20], 5: [16, 24, 25], 6: [18, 27, 30] };
  const [w, h, n] = dims[players];
  let s = newGame({ players, seed, width: w, height: h, planets: n, rules, difficulty: Array.isArray(difficulty) ? 'normal' : difficulty });
  if (Array.isArray(difficulty)) s.players.forEach((p, i) => (p.difficulty = difficulty[i % difficulty.length]));
  let guard = 0;
  while (s.phase === 'planning' && s.turn <= maxTurns) {
    s = autoCommitIdle(s);
    const next = nextPlanner(s);
    if (next) {
      s = runAiPlanning(s, next);
    } else {
      const before = s.planets.reduce((a, p) => a + p.ships, 0) + s.fleets.reduce((a, f) => a + f.ships, 0);
      const r = resolveTurn(s);
      assert.ok(r.ok, (r as { error?: string }).error);
      s = r.state;
      const after = s.planets.reduce((a, p) => a + p.ships, 0) + s.fleets.reduce((a, f) => a + f.ships, 0);
      assert.ok(after <= before + s.planets.reduce((a, p) => a + (p.ownerId ? p.production : 0), 0) + 1000, 'ships appeared');
      invariants(s);
    }
    if (++guard > maxTurns * 10) throw new Error('planning loop stuck');
  }
  return s;
}

test('AI-only games progress and finish without broken states', () => {
  const results: string[] = [];
  const configs: [number, Difficulty | Difficulty[]][] = [
    [2, 'easy'], [2, 'normal'], [2, 'hard'], [3, ['easy', 'normal', 'hard']], [4, 'normal'], [4, ['hard', 'normal', 'easy', 'hard']], [5, 'hard'], [6, ['easy', 'normal', 'hard']],
  ];
  let i = 0;
  for (const [players, diff] of configs) {
    for (const fog of [true, false]) {
      const s = playAiGame(`sim-${i++}`, players, diff, 400, { fogOfWar: fog });
      results.push(`${players}p ${Array.isArray(diff) ? diff.join('/') : diff} fog=${fog}: ${s.phase} at turn ${s.turn} winner=${s.result?.winnerIds.map((id) => s.players.find((p) => p.id === id)?.difficulty).join(',')}`);
      assert.ok(s.turn > 5, 'game should last several turns');
    }
  }
  console.log(results.join('\n'));
});
