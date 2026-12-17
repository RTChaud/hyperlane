import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseTwoSided,
  availableShips,
  buildView,
  cancelOrder,
  COMBAT_UPSET_PROBABILITY,
  commitTurn,
  createStandingOrder,
  decideTurn,
  distance,
  favouriteSurvivors,
  generateGalaxy,
  issueOrder,
  minShipsToBeFavourite,
  NEUTRAL_PLANET,
  resolveBattle,
  resolveTurn,
  Rng,
  STARTING_PLANET,
  surrender,
  travelTime,
  updateOrder,
  validateGalaxyParams,
  victoryProbabilities,
  activePlayers,
  type GameState,
} from '../src/engine';
import { newGame, withPlanets, totalShips } from './helpers';

function endRound(s: GameState): GameState {
  let state = s;
  for (const p of activePlayers(state)) {
    if (!state.committed.includes(p.id)) {
      const r = commitTurn(state, p.id);
      assert.ok(r.ok, (r as { error?: string }).error);
      state = r.state;
    }
  }
  const r = resolveTurn(state);
  assert.ok(r.ok, (r as { error?: string }).error);
  return r.state;
}

function order(s: GameState, owner: string, from: string, to: string, ships: number): GameState {
  const r = issueOrder(s, owner, from, to, ships);
  assert.ok(r.ok, (r as { error?: string }).error);
  return r.state;
}

/** Two players: P1 at a, P2 at d; neutral b and c. */
function arena(overrides: Record<string, Partial<GameState['planets'][number]>> = {}): GameState {
  const base = newGame({ players: 2 });
  return withPlanets(base, [
    { id: 'a', x: 1, y: 1, ownerId: 'P1', ships: 100, production: 10, attack: 70, defence: 70, ...overrides.a },
    { id: 'b', x: 3, y: 1, ownerId: null, ships: 20, production: 5, attack: 60, defence: 60, ...overrides.b },
    { id: 'c', x: 1, y: 9, ownerId: null, ships: 30, production: 3, attack: 50, defence: 50, ...overrides.c },
    { id: 'd', x: 8, y: 8, ownerId: 'P2', ships: 100, production: 10, attack: 70, defence: 70, ...overrides.d },
  ]);
}

describe('galaxy generation', () => {
  test('respects spacing, margins, unique names and starting statistics', () => {
    for (let i = 0; i < 25; i++) {
      const players = 2 + (i % 5);
      const dims = [[10, 15, 10], [12, 18, 15], [14, 21, 20], [16, 24, 25], [18, 27, 30]][players - 2];
      const r = generateGalaxy({ width: dims[0], height: dims[1], planetCount: dims[2], playerCount: players, balanced: i % 2 === 0, seed: `g${i}` });
      assert.ok(r.ok);
      const planets = r.galaxy.planets;
      assert.equal(planets.length, dims[2]);
      assert.equal(new Set(planets.map((p) => p.name)).size, planets.length, 'names are unique');
      assert.equal(new Set(planets.map((p) => `${p.x},${p.y}`)).size, planets.length, 'one planet per coordinate');
      for (const p of planets) {
        assert.ok(p.x >= 1 && p.y >= 1 && p.x <= dims[0] - 2 && p.y <= dims[1] - 2, 'not on boundary');
        assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
        for (const q of planets) if (p !== q) assert.ok(distance(p, q) >= 2, 'spacing');
      }
      const starts = planets.filter((p) => p.startSlot !== null);
      assert.equal(starts.length, players);
      assert.deepEqual(starts.map((s) => s.startSlot).sort(), Array.from({ length: players }, (_, k) => k));
      for (const s of starts) {
        assert.equal(s.ships, STARTING_PLANET.ships);
        assert.equal(s.production, STARTING_PLANET.production);
        assert.equal(s.attack, STARTING_PLANET.attack);
        assert.equal(s.defence, STARTING_PLANET.defence);
      }
      for (const n of planets.filter((p) => p.startSlot === null)) {
        assert.ok(n.ships >= NEUTRAL_PLANET.ships[0] && n.ships <= NEUTRAL_PLANET.ships[1]);
        assert.ok(n.production >= NEUTRAL_PLANET.production[0] && n.production <= NEUTRAL_PLANET.production[1]);
        assert.ok(n.attack >= NEUTRAL_PLANET.attack[0] && n.attack <= NEUTRAL_PLANET.attack[1]);
        assert.ok(n.defence >= NEUTRAL_PLANET.defence[0] && n.defence <= NEUTRAL_PLANET.defence[1]);
      }
    }
  });

  test('same seed gives the same galaxy; balanced starts are well separated', () => {
    const params = { width: 14, height: 21, planetCount: 20, playerCount: 4, balanced: true, seed: 'same' };
    const a = generateGalaxy(params);
    const b = generateGalaxy(params);
    assert.ok(a.ok && b.ok);
    assert.deepEqual(a.galaxy, b.galaxy);
    const starts = a.galaxy.planets.filter((p) => p.startSlot !== null);
    let min = Infinity;
    for (const s of starts) for (const t of starts) if (s !== t) min = Math.min(min, distance(s, t));
    assert.ok(min >= 6, `starts too close: ${min}`);
  });

  test('impossible configurations are rejected with the parameter to change', () => {
    const issues = validateGalaxyParams({ width: 6, height: 6, planetCount: 10, playerCount: 2 });
    assert.equal(issues[0].field, 'planets');
    assert.match(issues[0].message, /Increase width or height/);
    const tight = generateGalaxy({ width: 6, height: 6, planetCount: 4, playerCount: 2, balanced: true, seed: 'tight' });
    assert.ok(tight.ok, 'tight but possible galaxy is generated without looping');
    assert.equal(validateGalaxyParams({ width: 5, height: 10, planetCount: 4, playerCount: 2 })[0].field, 'width');
    assert.equal(validateGalaxyParams({ width: 10, height: 10, planetCount: 1, playerCount: 2 })[0].field, 'planets');
  });
});

describe('distance and travel', () => {
  test('euclidean distance and rounding up travel time', () => {
    assert.equal(distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
    assert.equal(travelTime(8.4, 2), 5);
    assert.equal(travelTime(4, 2), 2);
    assert.equal(travelTime(4.0000001, 2), 3);
    assert.equal(travelTime(0.5, 2), 1, 'minimum one turn');
    assert.equal(travelTime(Math.sqrt(8) * 2, 2), 3);
  });

  test('a one-turn fleet arrives after exactly one production phase', () => {
    let s = arena();
    s = order(s, 'P1', 'a', 'b', 50);
    s = endRound(s);
    const b = s.planets.find((p) => p.id === 'b')!;
    const a = s.planets.find((p) => p.id === 'a')!;
    assert.equal(s.turn, 2);
    assert.equal(b.ownerId, 'P1', 'captured on arrival at turn 2');
    assert.equal(a.ships, 100 - 50 + 10, 'one production phase on origin');
    assert.equal(s.fleets.length, 0);
  });

  test('fleet departing on turn 10 with travel 5 arrives on 15', () => {
    let s = arena();
    s.turn = 10;
    s = order(s, 'P1', 'a', 'c', 10); // distance 8 -> 4 turns at speed 2
    s = endRound(s);
    assert.equal(s.fleets[0].departureTurn, 10);
    assert.equal(s.fleets[0].arrivalTurn, 14);
    assert.equal(s.fleets[0].distance, 8);
  });
});

describe('orders and reservations', () => {
  test('confirmed orders reserve ships and cancelling releases them', () => {
    let s = arena();
    s = order(s, 'P1', 'a', 'b', 30);
    assert.equal(availableShips(s, 'a', 'P1'), 70);
    s = order(s, 'P1', 'a', 'c', 70);
    assert.equal(availableShips(s, 'a', 'P1'), 0);
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 1).ok, false, 'cannot reuse reserved ships');
    const id = s.pendingOrders[0].id;
    const r = cancelOrder(s, 'P1', id);
    assert.ok(r.ok);
    assert.equal(availableShips(r.state, 'a', 'P1'), 30);
    const u = updateOrder(r.state, 'P1', r.state.pendingOrders[0].id, { ships: 100 });
    assert.ok(u.ok);
    assert.equal(availableShips(u.state, 'a', 'P1'), 0);
  });

  test('invalid orders are rejected', () => {
    const s = arena();
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 0).ok, false);
    assert.equal(issueOrder(s, 'P1', 'a', 'b', -3).ok, false);
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 2.5).ok, false);
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 101).ok, false);
    assert.equal(issueOrder(s, 'P1', 'b', 'a', 1).ok, false, 'unowned origin');
    assert.equal(issueOrder(s, 'P1', 'a', 'a', 1).ok, false, 'same origin');
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 100).ok, true, 'all ships allowed');
    assert.equal(issueOrder(s, 'P1', 'a', 'b', 1).ok, true, 'one ship allowed');
  });

  test('committed orders are immutable and turns cannot be committed twice', () => {
    let s = order(arena(), 'P1', 'a', 'b', 10);
    const c = commitTurn(s, 'P1');
    assert.ok(c.ok);
    s = c.state;
    assert.equal(commitTurn(s, 'P1').ok, false);
    assert.equal(issueOrder(s, 'P1', 'a', 'c', 5).ok, false);
    assert.equal(cancelOrder(s, 'P1', s.pendingOrders[0].id).ok, false);
  });

  test('turn resolution cannot be duplicated', () => {
    let s = order(arena(), 'P1', 'a', 'c', 10);
    s = endRound(s);
    assert.equal(resolveTurn(s).ok, false, 'a resolved turn needs new commitments');
    // Re-resolving the same committed state is deterministic (safe after a crash).
    let pre = order(arena(), 'P1', 'a', 'b', 30);
    for (const p of ['P1', 'P2']) pre = (commitTurn(pre, p) as { state: GameState }).state;
    const r1 = resolveTurn(pre);
    const r2 = resolveTurn(pre);
    assert.ok(r1.ok && r2.ok);
    assert.deepEqual({ ...r1.state, updatedAt: 0 }, { ...r2.state, updatedAt: 0 });
  });
});

describe('standing orders', () => {
  test('run after manual orders, skip when short, never partial', () => {
    let s = arena({ a: { ships: 20, production: 0 } });
    let r = createStandingOrder(s, 'P1', 'a', 'c', 8);
    assert.ok(r.ok);
    s = r.state;
    assert.equal(createStandingOrder(s, 'P1', 'a', 'c', 3).ok, false, 'duplicates prevented');
    r = createStandingOrder(s, 'P1', 'a', 'b', 8);
    assert.ok(r.ok);
    s = r.state;
    s = order(s, 'P1', 'a', 'd', 10);
    s = endRound(s);
    // Manual 10 leaves 10: first standing (8) runs, second (8) is skipped.
    const fleets = s.fleets.filter((f) => f.ownerId === 'P1');
    assert.equal(fleets.filter((f) => f.standingOrderId).length + s.planets.filter((p) => p.id === 'b' && p.ownerId === 'P1').length, 1);
    const skipped = s.events.filter((e) => e.type === 'standingSkipped');
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].data.available, 2);
    assert.equal(s.planets.find((p) => p.id === 'a')!.ships, 2);
  });

  test('origin loss deactivates; destination ownership change notifies', () => {
    let s = arena({ a: { ships: 5, production: 0 }, c: { ownerId: 'P1', ships: 500 }, d: { ships: 300 } });
    s = (createStandingOrder(s, 'P1', 'a', 'b', 1) as { state: GameState }).state;
    s = order(s, 'P2', 'd', 'a', 300);
    for (let i = 0; i < 6 && s.planets.find((p) => p.id === 'a')!.ownerId === 'P1'; i++) s = endRound(s);
    assert.equal(s.planets.find((p) => p.id === 'a')!.ownerId, 'P2');
    const so = s.standingOrders[0];
    assert.equal(so.active, false);
    assert.ok(s.events.some((e) => e.type === 'standingInterrupted' && e.recipientId === 'P1'));
  });
});

describe('combat', () => {
  test('example from the rules: 100@70% vs 80@75% leaves 14 survivors', () => {
    const r = analyseTwoSided(100, 70, 80, 75);
    assert.equal(r.attackStrength, 70);
    assert.equal(r.defenceStrength, 60);
    assert.equal(r.favourite, 'attacker');
    assert.equal(r.attackerWinProbability, 0.95);
    assert.ok(Math.abs(r.defenderWinProbability - 0.05) < 1e-12);
    assert.equal(r.survivorsIfFavouriteWins, 14);
    assert.equal(r.survivorsIfUpset, 1);
    assert.equal(favouriteSurvivors(100, 7000, 6000), 14);
  });

  test('minimum ships to be favourite is strictly greater', () => {
    assert.equal(minShipsToBeFavourite(80, 75, 70), 86); // 86*70=6020 > 6000; 85*70=5950
    assert.equal(minShipsToBeFavourite(70, 70, 70), 71);
    assert.equal(minShipsToBeFavourite(0, 70, 70), 1);
  });

  test('equal strength is a coin flip with one survivor', () => {
    const probs = victoryProbabilities([
      { key: 'x', ships: 10, power: 700 },
      { key: 'y', ships: 10, power: 700 },
    ]);
    assert.equal(probs.x, 0.5);
    const a = resolveBattle([{ key: 'x', ships: 10, power: 700 }, { key: 'y', ships: 10, power: 700 }], () => 0.1);
    const b = resolveBattle([{ key: 'x', ships: 10, power: 700 }, { key: 'y', ships: 10, power: 700 }], () => 0.9);
    assert.equal(a.winnerKey, 'x');
    assert.equal(b.winnerKey, 'y');
    assert.equal(a.survivors, 1);
    assert.ok(a.tie);
  });

  test('upset winner keeps one ship; winners never exceed committed ships', () => {
    const upset = resolveBattle([{ key: 'big', ships: 100, power: 9000 }, { key: 'small', ships: 2, power: 80 }], () => 0.99);
    assert.equal(upset.winnerKey, 'small');
    assert.equal(upset.survivors, 1);
    assert.ok(upset.upset);
    const crush = resolveBattle([{ key: 'big', ships: 100, power: 9000 }, { key: 'small', ships: 1, power: 40 }], () => 0.1);
    assert.equal(crush.winnerKey, 'big');
    assert.ok(crush.survivors <= 100 && crush.survivors >= 1);
    const near = resolveBattle([{ key: 'a', ships: 10, power: 701 }, { key: 'b', ships: 10, power: 700 }], () => 0.1);
    assert.equal(near.survivors, 1, 'near-zero remaining strength still leaves one ship');
  });

  test('stronger side wins about 95% of seeded battles', () => {
    const rng = new Rng({ a: 1, b: 2, c: 3, d: 4 });
    let wins = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const ships = 10 + Math.floor(rng.next() * 100);
      const r = resolveBattle([{ key: 'att', ships, power: ships * 70 }, { key: 'def', ships: 20, power: 20 * 60 + 1 }], () => rng.next());
      const attStronger = ships * 70 > 20 * 60 + 1;
      if ((r.winnerKey === 'att') === attStronger) wins++;
    }
    const rate = wins / n;
    assert.ok(Math.abs(rate - (1 - COMBAT_UPSET_PROBABILITY)) < 0.01, `rate ${rate}`);
  });

  test('empty planet is captured without a roll', () => {
    let s = arena({ b: { ships: 0 } });
    const rngBefore = JSON.stringify(s.rng.combat);
    s = order(s, 'P1', 'a', 'b', 7);
    s = endRound(s);
    const b = s.planets.find((p) => p.id === 'b')!;
    assert.equal(b.ownerId, 'P1');
    assert.equal(b.ships, 7);
    assert.equal(JSON.stringify(s.rng.combat), rngBefore, 'no random draw consumed');
  });

  test('attack score is kept from departure; defence uses the planet', () => {
    let s = arena({ a: { attack: 90 }, b: { ships: 50, defence: 40, production: 1 } });
    s = order(s, 'P1', 'a', 'b', 30); // 30*90=2700 vs 50*40=2000
    s = endRound(s);
    const ev = s.events.find((e) => e.recipientId === 'P1' && (e.type === 'conquered' || e.type === 'attackFailed'))!;
    if (ev.type === 'conquered' && !ev.data.upset) assert.equal(ev.data.survivors, Math.floor((30 * (2700 - 2000)) / 2700));
    assert.equal(s.fleets.length, 0);
  });

  test('multiple fleets of one player combine with weighted attack', () => {
    let s = arena({ a: { ships: 100, attack: 80 }, d: { ships: 50, attack: 60, ownerId: 'P1' }, c: { ships: 0, production: 0 } });
    s.planets.find((p) => p.id === 'c')!.x = 5;
    s.planets.find((p) => p.id === 'c')!.y = 5;
    // Both a(1,1) and d(8,8) are ~5-5.6 units from c(5,5): same 3-turn trip at speed 2.
    s.players[1].status = 'active';
    s = order(s, 'P1', 'a', 'c', 100);
    s = order(s, 'P1', 'd', 'c', 50);
    const target = s.planets.find((p) => p.id === 'c')!;
    target.ownerId = 'P2';
    target.ships = 90;
    target.defence = 100;
    target.production = 0;
    // Add a P2 planet so P2 stays alive.
    s.planets.push({ id: 'e', name: 'E', x: 12, y: 1, ownerId: 'P2', ships: 1, production: 0, attack: 50, defence: 50, isStart: false });
    for (let i = 0; i < 4; i++) s = endRound(s);
    const ev = s.events.find((e) => e.recipientId === 'P1' && (e.type === 'conquered' || e.type === 'attackFailed'))!;
    assert.equal(ev.data.committed, 150, 'fleets combined');
    if (ev.type === 'conquered' && !ev.data.upset) {
      // power = 100*80 + 50*60 = 11000 vs 9000 -> floor(150 * 2000 / 11000) = 27
      assert.equal(ev.data.survivors, 27);
    }
  });

  test('friendly reinforcements join the garrison before combat', () => {
    let s = arena({ a: { ships: 100 }, b: { ownerId: 'P1', ships: 5, defence: 50, production: 0 }, d: { ships: 200 } });
    s.planets.find((p) => p.id === 'd')!.x = 5;
    s.planets.find((p) => p.id === 'd')!.y = 1; // d->b distance 2: one turn; a->b distance 2: one turn
    s = order(s, 'P1', 'a', 'b', 60);
    s = order(s, 'P2', 'd', 'b', 40); // 40*70=2800 vs (5+60)*50=3250
    s = endRound(s);
    assert.ok(s.events.some((e) => e.type === 'reinforced' && e.recipientId === 'P1' && e.data.ships === 60));
    const battle = s.events.find((e) => e.recipientId === 'P1' && (e.type === 'defended' || e.type === 'lost'))!;
    assert.ok(battle, 'battle happened');
  });

  test('simultaneous multi-faction attack is one battle independent of storage order', () => {
    const base = newGame({ players: 3 });
    const make = (reverse: boolean) => {
      let s = withPlanets(base, [
        { id: 'a', x: 1, y: 1, ownerId: 'P1', ships: 100 },
        { id: 'b', x: 5, y: 1, ownerId: null, ships: 10, defence: 50, production: 0 },
        { id: 'c', x: 9, y: 1, ownerId: 'P2', ships: 100 },
        { id: 'd', x: 5, y: 5, ownerId: 'P3', ships: 100 },
      ]);
      s = order(s, 'P1', 'a', 'b', 50);
      s = order(s, 'P2', 'c', 'b', 40);
      s = order(s, 'P3', 'd', 'b', 30);
      if (reverse) {
        s.pendingOrders.reverse();
        s.players.reverse();
      }
      for (let i = 0; i < 2; i++) s = endRound(s);
      return s;
    };
    const s1 = make(false);
    const s2 = make(true);
    const b1 = s1.planets.find((p) => p.id === 'b')!;
    const b2 = s2.planets.find((p) => p.id === 'b')!;
    assert.equal(b1.ownerId, b2.ownerId);
    assert.equal(b1.ships, b2.ships);
    const battles = s1.events.filter((e) => e.planetId === 'b' && ['conquered', 'attackFailed'].includes(e.type));
    assert.equal(battles.length, 3, 'every attacker took part in the same battle');
    assert.equal(battles.filter((e) => e.type === 'conquered').length, 1);
    const probs = victoryProbabilities([
      { key: 'neutral', ships: 10, power: 500 },
      { key: 'P1', ships: 50, power: 3500 },
      { key: 'P2', ships: 40, power: 2800 },
      { key: 'P3', ships: 30, power: 2100 },
    ]);
    assert.equal(probs.P1, 0.95);
    assert.ok(Math.abs(probs.P2 - (0.05 * 2800) / 5400) < 1e-12);
    assert.ok(Math.abs(Object.values(probs).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  });

  test('tied favourites share the favourite probability', () => {
    const p = victoryProbabilities([
      { key: 'a', ships: 10, power: 700 },
      { key: 'b', ships: 10, power: 700 },
      { key: 'c', ships: 5, power: 100 },
    ]);
    assert.equal(p.a, 0.475);
    assert.equal(p.b, 0.475);
    assert.ok(Math.abs(p.c - 0.05) < 1e-12);
  });
});

describe('production', () => {
  test('neutral planets never produce; owned planets do; captured planets start next phase', () => {
    let s = arena();
    const before = s.planets.find((p) => p.id === 'c')!.ships;
    s = order(s, 'P1', 'a', 'b', 60);
    s = endRound(s);
    assert.equal(s.planets.find((p) => p.id === 'c')!.ships, before);
    const b1 = s.planets.find((p) => p.id === 'b')!;
    assert.equal(b1.ownerId, 'P1');
    const shipsAfterCapture = b1.ships;
    s = endRound(s);
    assert.equal(s.planets.find((p) => p.id === 'b')!.ships, shipsAfterCapture + 5);
    assert.equal(s.planets.find((p) => p.id === 'd')!.ships, 120);
  });

  test('ship totals only change through production and combat losses', () => {
    let s = arena();
    s = order(s, 'P1', 'a', 'b', 40);
    s = order(s, 'P2', 'd', 'c', 50);
    for (let i = 0; i < 6; i++) {
      const before = totalShips(s);
      const prod = s.planets.filter((p) => p.ownerId).reduce((a, p) => a + p.production, 0);
      const lostBefore = Object.values(s.stats).reduce((a, x) => a + x.shipsLost, 0);
      const destroyedBefore = Object.values(s.stats).reduce((a, x) => a + x.shipsDestroyed, 0);
      s = endRound(s);
      const after = totalShips(s);
      assert.ok(after <= before + prod, 'no ships created');
      assert.ok(Object.values(s.stats).reduce((a, x) => a + x.shipsLost, 0) >= lostBefore);
      assert.ok(Object.values(s.stats).reduce((a, x) => a + x.shipsDestroyed, 0) >= destroyedBefore);
    }
  });
});

describe('fog of war and intelligence', () => {
  test('unexplored planets hide values; attacking reveals them and freezes last observation', () => {
    let s = arena({ c: { ships: 40, defence: 90 } });
    let v = buildView(s, 'P1');
    const c0 = v.planets.find((p) => p.id === 'c')!;
    assert.equal(c0.ships, null);
    assert.equal(c0.production, null);
    assert.equal(c0.knowledge, 'unexplored');
    assert.equal(v.planets.find((p) => p.id === 'a')!.ships, 100);
    s = order(s, 'P1', 'a', 'c', 1); // scouting with a single ship
    for (let i = 0; i < 4; i++) s = endRound(s);
    v = buildView(s, 'P1');
    const c1 = v.planets.find((p) => p.id === 'c')!;
    assert.equal(c1.knowledge, 'explored');
    assert.equal(c1.production, 3);
    assert.equal(c1.defence, 90);
    assert.equal(c1.ships, null, 'current count stays unknown');
    assert.equal(c1.lastShips, 39, 'surviving garrison after the battle');
    const observed = c1.lastObservedTurn;
    s = endRound(s);
    s.planets.find((p) => p.id === 'c')!.ships = 999; // changes out of sight
    const c2 = buildView(s, 'P1').planets.find((p) => p.id === 'c')!;
    assert.equal(c2.lastShips, 39, 'historical count does not silently update');
    assert.equal(c2.lastObservedTurn, observed);
  });

  test('enemy fleets and statistics are hidden under fog, visible without it', () => {
    let s = arena();
    s = order(s, 'P2', 'd', 'c', 10);
    s = endRound(s);
    const fog = buildView(s, 'P1');
    assert.equal(fog.fleets.length, 0);
    assert.equal(fog.players.find((p) => p.id === 'P2')!.production, null);
    assert.equal(fog.players.find((p) => p.id === 'P2')!.planetCount, 1, 'ownership is public');
    assert.ok(!JSON.stringify(fog).includes('"ships":100'), 'enemy garrison not leaked');
    s.rules.fogOfWar = false;
    const clear = buildView(s, 'P1');
    assert.equal(clear.fleets.length, 1);
    assert.equal(clear.planets.find((p) => p.id === 'd')!.ships, 100);
    assert.equal(clear.players.find((p) => p.id === 'P2')!.production, 10);
  });

  test('events reach only the players involved', () => {
    let s = arena();
    s = order(s, 'P1', 'a', 'b', 60);
    s = endRound(s);
    assert.ok(s.events.every((e) => e.recipientId === null || e.recipientId === 'P1'));
  });

  test('AI only receives restricted knowledge', () => {
    let s = arena({ d: { ships: 7 } });
    s = order(s, 'P1', 'a', 'c', 20);
    s = endRound(s);
    const view = buildView(s, 'P2');
    const text = JSON.stringify(view);
    assert.equal(view.fleets.filter((f) => f.ownerId !== 'P2').length, 0, 'no enemy fleets');
    assert.equal(view.pendingOrders.filter((o) => o.ownerId !== 'P2').length, 0);
    assert.equal(view.planets.find((p) => p.id === 'a')!.ships, null);
    assert.ok(!text.includes('"P1":{'), 'no rival intelligence records');
    // Decisions are a pure function of the view: changing hidden state changes nothing.
    const d1 = decideTurn(view, 'hard', undefined, s.rng.ai);
    const hidden = structuredClone(s);
    hidden.planets.find((p) => p.id === 'a')!.ships = 1;
    hidden.fleets = [];
    const d2 = decideTurn(buildView(hidden, 'P2'), 'hard', undefined, s.rng.ai);
    assert.deepEqual(d1.orders, d2.orders);
  });
});

describe('elimination and victory', () => {
  test('a player with fleets but no planets stays in the game', () => {
    let s = arena({ d: { ownerId: 'P1', ships: 10 }, a: { ships: 300 } });
    s.fleets.push({ id: 'fx', ownerId: 'P2', originId: 'd', destinationId: 'a', ships: 5, attack: 70, departureTurn: 1, arrivalTurn: 4, distance: 9.9, duration: 4, standingOrderId: null });
    s = endRound(s);
    assert.equal(s.players.find((p) => p.id === 'P2')!.status, 'active', 'still flying');
    assert.equal(s.phase, 'planning');
    for (let i = 0; i < 5 && s.phase === 'planning'; i++) s = endRound(s);
    assert.equal(s.players.find((p) => p.id === 'P2')!.status, 'eliminated');
    assert.equal(s.phase, 'finished');
    assert.deepEqual(s.result!.winnerIds, ['P1']);
    assert.ok(s.events.some((e) => e.type === 'playerEliminated' && e.data.playerId === 'P2'));
  });

  test('turn limit ranks by planets, then production, then ships', () => {
    let s = arena();
    s.rules.turnLimit = 2;
    s = order(s, 'P1', 'a', 'b', 60);
    s = endRound(s);
    assert.equal(s.phase, 'planning');
    s = endRound(s);
    assert.equal(s.phase, 'finished');
    assert.equal(s.result!.reason, 'turnLimit');
    if (s.planets.filter((p) => p.ownerId === 'P1').length > 1) assert.deepEqual(s.result!.winnerIds, ['P1']);
  });

  test('turn limit tie is a draw', () => {
    let s = arena();
    s.rules.turnLimit = 1;
    s = endRound(s);
    assert.equal(s.result!.outcome, 'draw');
    assert.deepEqual(s.result!.winnerIds.slice().sort(), ['P1', 'P2']);
  });

  test('surrender turns planets neutral and ends a two-player game', () => {
    let s = arena();
    s = order(s, 'P1', 'a', 'c', 10);
    s = (createStandingOrder(s, 'P1', 'a', 'b', 2) as { state: GameState }).state;
    s = endRound(s);
    const r = surrender(s, 'P1');
    assert.ok(r.ok);
    const a = r.state.planets.find((p) => p.id === 'a')!;
    assert.equal(a.ownerId, null);
    assert.equal(a.ships, s.planets.find((p) => p.id === 'a')!.ships);
    assert.equal(r.state.fleets.filter((f) => f.ownerId === 'P1').length, 0);
    assert.equal(r.state.standingOrders.length, 0);
    assert.equal(r.state.phase, 'finished');
    assert.deepEqual(r.state.result!.winnerIds, ['P2']);
  });
});
