/**
 * Application controller: game flow (planning order, AI turns, resolution),
 * persistence and app-level actions. UI components call these functions.
 */
import { runAiPlanning } from '../engine/ai/runner';
import { createGame } from '../engine/game';
import { generateGalaxy } from '../engine/galaxy';
import { randomSeed } from '../engine/rng';
import type { AppSettings } from '../engine/save';
import { activeHumans, draft, playerById } from '../engine/state';
import { autoCommitIdle, commitTurn, nextPlanner, resolveTurn, surrender } from '../engine/turn';
import type { EngineResult, GameState, PlayerId } from '../engine/types';
import { IndexedDbBackend, requestPersistentStorage } from '../storage/indexeddb';
import { Repository } from '../storage/repository';
import { play, setSoundEnabled } from './sound';
import { getState, setState, type Screen, type Toast } from './store';

export const repo = new Repository(new IndexedDbBackend());

/** Simulation delays (ms) for spectator speeds. */
export const SPECTATE_SPEEDS = [
  { label: 'Slow', delay: 1600 },
  { label: 'Normal', delay: 700 },
  { label: 'Fast', delay: 220 },
  { label: 'Max', delay: 0 },
];

let loopToken = 0;
let stepRequested = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

export async function initApp(): Promise<void> {
  try {
    const settings = await repo.getSettings();
    setSoundEnabled(settings.sound);
    applyAnimations(settings.animations);
    setState({ settings });
    await refreshContinue();
  } catch {
    toast('Storage is unavailable. Games cannot be saved in this browser.', 'error');
  }
  setState({ ready: true });
  void requestPersistentStorage();
}

function applyAnimations(on: boolean) {
  document.documentElement.classList.toggle('no-anim', !on);
}

export async function refreshContinue(): Promise<void> {
  const c = await repo.continueCandidate();
  setState({ continueId: c?.id ?? null });
}

export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  if (toastTimer) clearTimeout(toastTimer);
  setState({ toast: { id: Date.now(), text, kind } });
  toastTimer = setTimeout(() => setState({ toast: null }), kind === 'error' ? 3800 : 2400);
  if (kind === 'error') play('error');
}

export function go(screen: Screen): void {
  if (screen !== 'game') stopLoop();
  setState({ screen });
  if (screen === 'menu') void refreshContinue();
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<void> {
  const settings = { ...getState().settings, ...patch };
  setState({ settings });
  setSoundEnabled(settings.sound);
  applyAnimations(settings.animations);
  await repo.saveSettings(settings);
}

// ------------------------------------------------------------ persistence

/** Replace the current game state; persists unless told otherwise. */
export function commitState(next: GameState, save = true): void {
  setState({ game: next });
  if (save) {
    repo.saveGame(next).catch(() => toast('Could not save the game.', 'error'));
  }
}

/** Apply an engine result, reporting validation errors. */
export function apply(result: EngineResult): boolean {
  if (!result.ok) {
    toast(result.error, 'error');
    return false;
  }
  commitState(result.state);
  return true;
}

// ------------------------------------------------------------ game lifecycle

export function stopLoop(): void {
  loopToken += 1;
  setState({ busy: null, spectate: { ...getState().spectate, running: false } });
}

export async function openGame(state: GameState): Promise<void> {
  stopLoop();
  setState({
    game: state,
    screen: 'game',
    viewerId: null,
    handoffFor: null,
    busy: null,
    eliminatedNotice: null,
    spectateAcknowledged: false,
    spectate: { running: false, speed: getState().spectate.speed },
  });
  await repo.saveGame(state).catch(() => undefined);
  settle();
}

export async function loadAndOpen(id: string): Promise<void> {
  const state = await repo.loadGame(id);
  if (!state) {
    toast('This save could not be opened.', 'error');
    return;
  }
  await openGame(state);
}

export async function startNewGame(state: GameState): Promise<void> {
  await repo.consumeGameName();
  await openGame(state);
}

/** Play again with the same players and rules on a freshly generated galaxy. */
export async function playAgain(): Promise<void> {
  const old = getState().game;
  if (!old) return;
  const galaxy = generateGalaxy({
    width: old.galaxy.width,
    height: old.galaxy.height,
    planetCount: old.galaxy.planetCount,
    playerCount: old.players.length,
    balanced: old.rules.balancedStarts,
    seed: randomSeed(),
  });
  if (!galaxy.ok) {
    toast(galaxy.issue.message, 'error');
    return;
  }
  const name = await repo.peekGameName();
  const players = old.players
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map((p) => ({ id: `${p.id.split('~')[0]}~${Date.now().toString(36)}`, name: p.name, species: p.species, isHuman: p.isHuman, difficulty: p.difficulty, color: p.color }));
  const state = createGame({ name, players, rules: { ...old.rules }, galaxy: galaxy.galaxy });
  await startNewGame(state);
}

/**
 * Advance the game as far as possible without human input: auto-commit idle
 * players, run AI planning, resolve turns and hand over to the next human.
 */
export function settle(): void {
  const token = ++loopToken;
  void runLoop(token);
}

async function runLoop(token: number): Promise<void> {
  for (let guard = 0; guard < 10000; guard++) {
    if (token !== loopToken) return;
    let s = getState().game;
    if (!s) return;

    if (s.phase === 'finished') {
      await onFinished(s);
      if (token === loopToken) setState({ busy: null, viewerId: null, handoffFor: null });
      return;
    }

    const idle = autoCommitIdle(s);
    if (idle !== s) {
      commitState(idle, false);
      s = idle;
    }

    const humans = activeHumans(s);
    if (humans.length === 0) {
      // Spectating: all-AI game, or every human is out.
      const hadHumans = s.players.some((p) => p.isHuman);
      if (hadHumans && !getState().spectateAcknowledged) {
        const out = s.players.filter((p) => p.isHuman).sort((a, b) => (b.eliminatedTurn ?? 0) - (a.eliminatedTurn ?? 0))[0];
        setState({ eliminatedNotice: out.id, viewerId: null, handoffFor: null, busy: null });
        return;
      }
      setState({ viewerId: null, handoffFor: null });
      if (!getState().spectate.running && !stepRequested) {
        setState({ busy: null });
        return;
      }
      await spectatorTurn(token);
      if (token !== loopToken) return;
      if (stepRequested) {
        stepRequested = false;
        if (!getState().spectate.running) {
          setState({ busy: null });
          continue;
        }
      }
      await tick(SPECTATE_SPEEDS[getState().spectate.speed].delay);
      continue;
    }

    const next = nextPlanner(s);
    if (next === null) {
      setState({ busy: 'Resolving turn' });
      await tick(30);
      if (token !== loopToken) return;
      const r = resolveTurn(getState().game as GameState);
      if (!r.ok) {
        toast(r.error, 'error');
        setState({ busy: null });
        return;
      }
      commitState(r.state);
      continue;
    }

    const player = playerById(s, next);
    if (!player) return;
    if (player.isHuman) {
      setState({ busy: null });
      if (humans.length > 1 && getState().viewerId !== next) setState({ handoffFor: next });
      else setState({ viewerId: next, handoffFor: null });
      return;
    }
    setState({ busy: 'Opponents are planning' });
    await tick(16);
    if (token !== loopToken) return;
    commitState(runAiPlanning(getState().game as GameState, next), false);
  }
}

/** All AIs plan, then the turn resolves (spectator mode). */
async function spectatorTurn(token: number): Promise<void> {
  setState({ busy: getState().spectate.running ? null : 'Simulating turn' });
  for (let i = 0; i < 20; i++) {
    if (token !== loopToken) return;
    let s = autoCommitIdle(getState().game as GameState);
    const next = nextPlanner(s);
    if (next === null) break;
    s = runAiPlanning(s, next);
    commitState(s, false);
    await tick(0);
  }
  if (token !== loopToken) return;
  const r = resolveTurn(getState().game as GameState);
  if (r.ok) commitState(r.state);
}

async function onFinished(s: GameState): Promise<void> {
  if (s.careerRecorded) return;
  try {
    await repo.recordCompletedGame(s);
    const next = draft(s);
    next.careerRecorded = true;
    commitState(next);
    const humans = s.players.filter((p) => p.isHuman);
    if (humans.length === 1) play(s.result?.winnerIds.includes(humans[0].id) ? 'win' : 'loss');
    else play('win');
  } catch {
    toast('Could not record the result.', 'error');
  }
}

export function acknowledgeHandoff(): void {
  const id = getState().handoffFor;
  if (!id) return;
  setState({ viewerId: id, handoffFor: null });
}

export function endTurn(): void {
  const { game, viewerId, busy } = getState();
  if (!game || !viewerId || busy) return;
  setState({ busy: 'Ending turn' });
  const r = commitTurn(game, viewerId);
  if (!r.ok) {
    setState({ busy: null });
    toast(r.error, 'error');
    return;
  }
  play('endTurn');
  commitState(r.state);
  settle();
}

export function markReportSeen(playerId: PlayerId): void {
  const s = getState().game;
  if (!s) return;
  const next = draft(s);
  next.reportSeen[playerId] = s.turn;
  commitState(next);
}

export function surrenderCurrent(): void {
  const { game, viewerId } = getState();
  if (!game || !viewerId) return;
  const r = surrender(game, viewerId);
  if (!apply(r)) return;
  toast('You surrendered.');
  setState({ viewerId: null });
  settle();
}

// ------------------------------------------------------------ spectator controls

export function setSpectateRunning(running: boolean): void {
  setState({ spectate: { ...getState().spectate, running } });
  if (running) settle();
}

export function spectateStep(): void {
  if (getState().spectate.running) return;
  stepRequested = true;
  settle();
}

export function setSpectateSpeed(speed: number): void {
  setState({ spectate: { ...getState().spectate, speed } });
}

export function chooseSpectate(): void {
  setState({ eliminatedNotice: null, spectateAcknowledged: true });
  settle();
}

export async function leaveToMenu(): Promise<void> {
  stopLoop();
  await repo.flush();
  setState({ screen: 'menu', eliminatedNotice: null, handoffFor: null });
  await refreshContinue();
}

// ------------------------------------------------------------ files

export async function shareOrDownload(filename: string, data: unknown): Promise<void> {
  const json = JSON.stringify(data);
  const blob = new Blob([json], { type: 'application/json' });
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type: 'application/json' }) : null;
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
  if (file && standalone && nav.canShare && nav.canShare({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function pickJsonFile(): Promise<unknown | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(JSON.parse(await file.text()));
      } catch {
        toast('That file is not valid JSON.', 'error');
        resolve(null);
      }
    };
    input.click();
  });
}

export async function importFromFile(): Promise<boolean> {
  const raw = await pickJsonFile();
  if (raw === null) return false;
  const r = await repo.importData(raw);
  if (!r.ok) {
    toast(r.error, 'error');
    return false;
  }
  const { gamesAdded, gamesRenamed, recordsAdded } = r.report;
  const parts = [`${gamesAdded} game${gamesAdded === 1 ? '' : 's'} imported`];
  if (gamesRenamed) parts.push(`${gamesRenamed} kept as copies`);
  if (recordsAdded) parts.push(`${recordsAdded} records added`);
  toast(parts.join(', '), 'success');
  const settings = await repo.getSettings();
  setState({ settings });
  setSoundEnabled(settings.sound);
  applyAnimations(settings.animations);
  await refreshContinue();
  return true;
}

export function fileStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9 _.-]/g, '').trim().replace(/\s+/g, '-') || 'hyperlane';
}

/** Flush saves when the app is backgrounded. */
export function installLifecycleHandlers(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void repo.flush();
      const g = getState().game;
      if (g && getState().screen === 'game') repo.saveGame(g).catch(() => undefined);
      if (getState().spectate.running) setSpectateRunning(false);
    }
  });
  window.addEventListener('pagehide', () => {
    void repo.flush();
  });
}
