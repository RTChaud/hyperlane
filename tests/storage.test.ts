import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryBackend } from '../src/storage/backend';
import { Repository } from '../src/storage/repository';
import { commitTurn, computeCareer, issueOrder, migrateGame, resolveTurn, surrender, validateGameState, SAVE_VERSION, type GameState } from '../src/engine';
import { newGame } from './helpers';

function bump(s: GameState, n = 1): GameState {
  const c = structuredClone(s);
  c.revision += n;
  return c;
}

function playRounds(s: GameState, rounds: number, orders: (s: GameState) => GameState = (x) => x): GameState {
  let state = s;
  for (let i = 0; i < rounds && state.phase === 'planning'; i++) {
    state = orders(state);
    for (const p of state.players.filter((x) => x.status === 'active')) {
      const r = commitTurn(state, p.id);
      if (r.ok) state = r.state;
    }
    const r = resolveTurn(state);
    assert.ok(r.ok);
    state = r.state;
  }
  return state;
}

describe('saving and loading', () => {
  test('round trip and newer revisions only', async () => {
    const repo = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    await repo.saveGame(g);
    assert.deepEqual(await repo.loadGame(g.id), g);
    const newer = bump(g, 2);
    newer.name = 'Newer';
    const older = bump(g, 1);
    older.name = 'Older';
    // Overlapping saves issued out of order: the older one must not win.
    await Promise.all([repo.saveGame(newer), repo.saveGame(older)]);
    assert.equal((await repo.loadGame(g.id))!.name, 'Newer');
    const cont = await repo.continueCandidate();
    assert.equal(cont!.id, g.id);
  });

  test('duplicate and save-as create independent games', async () => {
    const repo = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    await repo.saveGame(g);
    const copy = await repo.duplicateGame(g.id);
    assert.ok(copy);
    assert.notEqual(copy!.id, g.id);
    const changed = bump(copy!, 1);
    changed.turn = 9;
    await repo.saveGame(changed);
    assert.equal((await repo.loadGame(g.id))!.turn, 1, 'original untouched');
    assert.equal((await repo.listGames()).length, 2);
    await repo.deleteGame(copy!.id);
    assert.equal((await repo.listGames()).length, 1);
  });

  test('reloading a save and repeating actions reproduces the same results', () => {
    const g = newGame({ players: 3, seed: 'replay' });
    const actions = (s: GameState) => {
      const mine = s.planets.find((p) => p.ownerId === 'P1' && p.ships > 4);
      const target = s.planets.find((p) => p.ownerId !== 'P1');
      if (!mine || !target) return s;
      const r = issueOrder(s, 'P1', mine.id, target.id, Math.floor(mine.ships / 2));
      return r.ok ? r.state : s;
    };
    const mid = playRounds(g, 5, actions);
    const reloaded = migrateGame(JSON.parse(JSON.stringify(mid)));
    assert.ok(reloaded.ok);
    const a = playRounds(mid, 10, actions);
    const b = playRounds(reloaded.state, 10, actions);
    const strip = (s: GameState) => ({ ...s, updatedAt: 0 });
    assert.deepEqual(strip(a), strip(b));
  });
});

describe('save format', () => {
  test('validation rejects malformed or future saves', () => {
    const g = newGame({ players: 2 });
    assert.deepEqual(validateGameState(g), []);
    assert.equal(migrateGame({ ...g, saveVersion: SAVE_VERSION + 1 }).ok, false);
    assert.equal(migrateGame({ ...g, planets: 'nope' }).ok, false);
    assert.equal(migrateGame({ hello: 'world' }).ok, false);
    const bad = structuredClone(g);
    bad.fleets.push({ id: 'f', ownerId: 'ghost', originId: 'x', destinationId: 'y', ships: 3, attack: 70, departureTurn: 1, arrivalTurn: 2, distance: 1, duration: 1, standingOrderId: null });
    assert.ok(validateGameState(bad).length > 0);
    const neg = structuredClone(g);
    neg.planets[0].ships = -1;
    assert.ok(validateGameState(neg).length > 0);
  });
});

describe('import and export', () => {
  test('single game export/import never overwrites existing games', async () => {
    const repo = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    await repo.saveGame(g);
    const exported = JSON.parse(JSON.stringify(await repo.exportGame(g.id)));
    const same = await repo.importData(exported);
    assert.ok(same.ok);
    assert.equal((await repo.listGames()).length, 1, 'identical copy skipped');
    const changed = structuredClone(exported);
    changed.game.turn = 7;
    changed.game.revision += 1;
    const r = await repo.importData(changed);
    assert.ok(r.ok);
    assert.equal(r.report.gamesRenamed, 1);
    const games = await repo.listGames();
    assert.equal(games.length, 2);
    assert.equal((await repo.loadGame(g.id))!.turn, 1, 'existing game kept');
    assert.ok(games.some((x) => x.name.endsWith('(imported)')));
  });

  test('malformed files are rejected without touching data', async () => {
    const repo = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    await repo.saveGame(g);
    for (const bad of [null, 42, { format: 'other' }, { format: 'hyperlane-backup', saveVersion: 1, games: [{ broken: true }], records: [] }, { format: 'hyperlane-game-export', saveVersion: 1, game: {} }]) {
      const r = await repo.importData(bad);
      assert.equal(r.ok, false);
    }
    assert.equal((await repo.listGames()).length, 1);
    assert.deepEqual(await repo.loadGame(g.id), g);
  });

  test('full backup restores games, records and settings on a new device', async () => {
    const a = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    await a.saveGame(g);
    const finished = surrender(g, 'P2');
    assert.ok(finished.ok);
    await a.saveGame(finished.state);
    assert.ok(await a.recordCompletedGame(finished.state));
    await a.saveSettings({ sound: false, animations: false, showGrid: true, showRoutes: false });
    await a.consumeGameName();
    const backup = JSON.parse(JSON.stringify(await a.exportAll()));

    const b = new Repository(new MemoryBackend());
    const r = await b.importData(backup);
    assert.ok(r.ok);
    assert.equal(r.report.gamesAdded, 1);
    assert.equal(r.report.recordsAdded, 1);
    assert.equal((await b.listRecords()).length, 1);
    assert.deepEqual(await b.getSettings(), { sound: false, animations: false, showGrid: true, showRoutes: false });
    assert.equal(await b.peekGameName(), 'Hyperlane 002');
    // Importing the same backup again adds nothing.
    const again = await b.importData(backup);
    assert.ok(again.ok);
    assert.equal(again.report.recordsAdded, 0);
    assert.equal((await b.listGames()).length, 1);
  });
});

describe('career statistics', () => {
  test('completed games are counted once; AI-only games are excluded', async () => {
    const repo = new Repository(new MemoryBackend());
    const g = newGame({ players: 2, humans: 1 });
    const done = surrender(g, 'P2');
    assert.ok(done.ok);
    assert.equal(await repo.recordCompletedGame(done.state), true);
    assert.equal(await repo.recordCompletedGame(done.state), false, 'second record ignored');
    const flagged = { ...done.state, careerRecorded: true };
    assert.equal(await repo.recordCompletedGame(flagged), false);
    const ai = surrender(newGame({ players: 2, humans: 0, seed: 'ai' }), 'P2');
    assert.ok(ai.ok);
    const aiState = { ...ai.state, id: 'game_ai' };
    await repo.recordCompletedGame(aiState);
    const records = await repo.listRecords();
    assert.equal(records.length, 2);
    const career = computeCareer([...records, ...records]);
    assert.equal(career.gamesPlayed, 1);
    assert.equal(career.gamesWon, 1);
    assert.equal(career.winPercentage, 100);
    assert.equal(career.byOpponents[0].key, '1');
    await repo.resetCareer();
    assert.equal((await repo.listRecords()).length, 0);
  });

  test('each human in a pass-and-play game gets an individual result', () => {
    const g = newGame({ players: 3, humans: 2 });
    const r = surrender(g, 'P1');
    assert.ok(r.ok);
    const r2 = surrender(r.state, 'P3');
    assert.ok(r2.ok);
    const repoRecord = computeCareer([
      {
        gameId: 'x',
        name: 'x',
        completedAt: 0,
        playerCount: 3,
        width: 10,
        height: 15,
        planetCount: 10,
        difficulty: 'normal',
        fogOfWar: true,
        turns: 1,
        winnerNames: ['Gungans'],
        outcome: 'victory',
        aiOnly: false,
        humans: [
          { playerId: 'P1', name: 'Wookiees', species: 'Wookiees', result: 'loss', opponents: 2, planetsConquered: 0, planetsLost: 0, shipsProduced: 0, shipsDestroyed: 0, shipsLost: 0, battlesWon: 0, battlesLost: 0 },
          { playerId: 'P2', name: 'Gungans', species: 'Gungans', result: 'win', opponents: 2, planetsConquered: 0, planetsLost: 0, shipsProduced: 0, shipsDestroyed: 0, shipsLost: 0, battlesWon: 0, battlesLost: 0 },
        ],
      },
    ]);
    assert.equal(repoRecord.gamesPlayed, 2);
    assert.equal(repoRecord.gamesWon, 1);
    assert.equal(r2.state.phase, 'finished');
    assert.deepEqual(r2.state.result!.winnerIds, ['P2']);
  });
});
