import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS, type AppSettings } from '../engine/save';
import type { GameState, PlayerId } from '../engine/types';

export type Screen = 'menu' | 'newGame' | 'load' | 'career' | 'game';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface PromptRequest {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  onSubmit: (value: string) => void;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export interface AppState {
  ready: boolean;
  screen: Screen;
  settings: AppSettings;
  game: GameState | null;
  /** Player whose private view is shown; null = spectator. */
  viewerId: PlayerId | null;
  /** Pass-and-play privacy screen for this player. */
  handoffFor: PlayerId | null;
  busy: string | null;
  spectate: { running: boolean; speed: number };
  /** A human was eliminated and no human remains: offer spectate or menu. */
  eliminatedNotice: PlayerId | null;
  spectateAcknowledged: boolean;
  toast: Toast | null;
  confirm: ConfirmRequest | null;
  prompt: PromptRequest | null;
  settingsOpen: boolean;
  continueId: string | null;
  /** Screen to return to from Load Game. */
  loadReturn: Screen;
}

let state: AppState = {
  ready: false,
  screen: 'menu',
  settings: { ...DEFAULT_SETTINGS },
  game: null,
  viewerId: null,
  handoffFor: null,
  busy: null,
  spectate: { running: false, speed: 1 },
  eliminatedNotice: null,
  spectateAcknowledged: false,
  toast: null,
  confirm: null,
  prompt: null,
  settingsOpen: false,
  continueId: null,
  loadReturn: 'menu',
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Select a slice of app state. Selectors must return stable values. */
export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}
