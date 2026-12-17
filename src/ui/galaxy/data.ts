import { COLOR_HEX } from '../../engine/data/colors';
import type { PlayerView } from '../../engine/intel';
import { initial } from '../format';
import type { PendingLine, RenderData } from './renderer';

export function playerColors(view: PlayerView): { colors: Record<string, string>; initials: Record<string, string> } {
  const colors: Record<string, string> = {};
  const initials: Record<string, string> = {};
  for (const p of view.players) {
    colors[p.id] = COLOR_HEX[p.color];
    initials[p.id] = initial(p.name);
  }
  return { colors, initials };
}

export function renderData(
  view: PlayerView,
  opts: Partial<Omit<RenderData, 'view' | 'colors' | 'initials'>> & { showGrid: boolean; showRoutes: boolean; animations: boolean },
): RenderData {
  const { colors, initials } = playerColors(view);
  const pendingLines: PendingLine[] =
    opts.pendingLines ??
    view.pendingOrders.map((o) => ({ id: o.id, fromId: o.originId, toId: o.destinationId, color: colors[o.ownerId] ?? '#fff', ships: o.ships }));
  return {
    view,
    colors,
    initials,
    selectedId: opts.selectedId ?? null,
    secondaryId: opts.secondaryId ?? null,
    highlightIds: opts.highlightIds ?? null,
    pendingLines,
    highlightFleetId: opts.highlightFleetId ?? null,
    showGrid: opts.showGrid,
    showRoutes: opts.showRoutes,
    animations: opts.animations,
    hideNeutralShips: opts.hideNeutralShips,
  };
}
