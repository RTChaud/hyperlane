import type { GameEvent, GameState, PlayerId } from '../../engine/types';
import type { IconName } from '../icons';
import { num } from '../format';

export interface EventDisplay {
  title: string;
  tone: 'good' | 'bad' | 'neutral' | 'warn' | 'accent';
  icon: IconName;
  subject: string | null;
  lines: string[];
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

export function describeEvent(e: GameEvent): EventDisplay {
  const d = e.data;
  switch (e.type) {
    case 'conquered':
      return {
        title: 'Planet conquered',
        tone: 'good',
        icon: 'flag',
        subject: s(d.planet),
        lines: [
          `Captured from ${s(d.previousOwner)}`,
          `Enemy ships destroyed: ${num(d.enemyShipsDestroyed as number)}`,
          `Your ships lost: ${num(d.shipsLost as number)}`,
          `Surviving ships: ${num(d.survivors as number)}`,
          ...(d.upset ? ['Against the odds'] : []),
        ],
      };
    case 'lost':
      return {
        title: 'Planet lost',
        tone: 'bad',
        icon: 'warning',
        subject: s(d.planet),
        lines: [`Captured by ${s(d.newOwner)}`, `Your ships lost: ${num(d.shipsLost as number)}`, `Enemy ships destroyed: ${num(d.enemyShipsDestroyed as number)}`, `Enemy garrison now: ${num(d.remainingGarrison as number)}`],
      };
    case 'defended':
      return {
        title: 'Successful defence',
        tone: 'good',
        icon: 'shield',
        subject: s(d.planet),
        lines: [`Attacked by ${s(d.attackers)}`, `Enemy ships destroyed: ${num(d.enemyShipsDestroyed as number)}`, `Your ships lost: ${num(d.shipsLost as number)}`, `Surviving ships: ${num(d.survivors as number)}`],
      };
    case 'attackFailed':
      return {
        title: 'Failed attack',
        tone: 'bad',
        icon: 'combat',
        subject: s(d.planet),
        lines: [
          `Defender: ${s(d.winner)}`,
          `Garrison observed: ${num(d.defenderShips as number)}`,
          `Your ships lost: ${num(d.shipsLost as number)}`,
          `Enemy ships destroyed: ${num(d.enemyShipsDestroyed as number)}`,
          `Remaining garrison: ${num(d.remainingGarrison as number)}`,
          ...(d.upset ? ['An unexpected defeat'] : []),
        ],
      };
    case 'reinforced':
      return { title: 'Reinforcements received', tone: 'neutral', icon: 'fleet', subject: s(d.planet), lines: [`${num(d.ships as number)} ships arrived`] };
    case 'standingSkipped':
      return {
        title: 'Standing order skipped',
        tone: 'warn',
        icon: 'repeat',
        subject: s(d.origin),
        lines: [`${s(d.origin)} to ${s(d.destination)}: needed ${num(d.ships as number)}, ${num(d.available as number)} available`],
      };
    case 'standingInterrupted':
      return { title: 'Standing order interrupted', tone: 'bad', icon: 'repeat', subject: s(d.origin), lines: [`${s(d.origin)} was lost. The order to ${s(d.destination)} is paused.`] };
    case 'standingPurposeChanged':
      return {
        title: 'Standing order target changed',
        tone: 'warn',
        icon: 'repeat',
        subject: s(d.destination),
        lines: [`${s(d.destination)} changed from ${s(d.from)} to ${s(d.to)}.`, d.nowFriendly ? `Ships from ${s(d.origin)} will now reinforce it.` : `Ships from ${s(d.origin)} will now attack it.`],
      };
    case 'playerEliminated':
      return { title: 'Player eliminated', tone: 'accent', icon: 'warning', subject: null, lines: [`${s(d.playerName)} has been eliminated.`] };
    case 'surrendered':
      return { title: 'Player surrendered', tone: 'accent', icon: 'flag', subject: null, lines: [`${s(d.playerName)} surrendered. Their planets are now neutral.`] };
    case 'victory':
      return { title: 'Victory', tone: 'good', icon: 'trophy', subject: null, lines: ['You won the game.'] };
    case 'defeat':
      return { title: 'Defeat', tone: 'bad', icon: 'warning', subject: null, lines: ['You lost the game.'] };
    case 'draw':
      return { title: 'Draw', tone: 'neutral', icon: 'flag', subject: null, lines: ['The game ended in a draw.'] };
  }
}

/** Events a viewer may see. Omniscient viewers (null) see everything. */
export function visibleEvents(state: GameState, viewerId: PlayerId | null, turn?: number): GameEvent[] {
  return state.events.filter((e) => (turn === undefined || e.turn === turn) && (viewerId === null || e.recipientId === null || e.recipientId === viewerId));
}

/** Events worth a report at the start of a planning phase. */
export function reportEvents(state: GameState, viewerId: PlayerId): GameEvent[] {
  return visibleEvents(state, viewerId, state.turn).filter((e) => !['victory', 'defeat', 'draw'].includes(e.type));
}
