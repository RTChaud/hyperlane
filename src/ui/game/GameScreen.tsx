import { useEffect, useMemo, useRef, useState } from 'react';
import { COLOR_HEX } from '../../engine/data/colors';
import { availableShips } from '../../engine/fleets';
import { buildView, spectatorAllowed } from '../../engine/intel';
import { playerById } from '../../engine/state';
import type { Fleet, GameState } from '../../engine/types';
import {
  acknowledgeHandoff,
  endTurn,
  leaveToMenu,
  markReportSeen,
  repo,
  setSpectateRunning,
  setSpectateSpeed,
  SPECTATE_SPEEDS,
  spectateStep,
  surrenderCurrent,
  toast,
  openGame,
} from '../controller';
import { num } from '../format';
import { Icon } from '../icons';
import { confirmAction, IconButton, PlayerLogo, promptText, Sheet } from '../components/common';
import { GalaxyView, type GalaxyHandle } from '../galaxy/GalaxyView';
import { renderData } from '../galaxy/data';
import { setState, useApp } from '../store';
import { CombatSheet, DistanceSheet } from './Calculators';
import { reportEvents } from './events';
import { FleetCommand } from './FleetCommand';
import { GameStatsScreen, RulesSheet, TurnHistoryScreen } from './InfoScreens';
import { EliminatedDialog, GameOver, Handoff, TurnReport } from './Overlays';
import { FleetOrderSheet, PlanetSheet, StandingOrderSheet } from './PlanetSheets';
import { PlanetsScreen } from './PlanetsScreen';

type Slot = 'a' | 'b';
type Overlay =
  | { kind: 'none' }
  | { kind: 'planet'; id: string }
  | { kind: 'send'; originId: string; destId: string | null; ships: number; editOrderId?: string }
  | { kind: 'standing'; originId: string | null; destId: string | null; ships: number; editId?: string }
  | { kind: 'distance'; a: string | null; b: string | null; active: Slot }
  | { kind: 'combat'; mode: 'manual' | 'planets'; a: string | null; b: string | null; active: Slot }
  | { kind: 'fleets'; tab: 'transit' | 'pending' | 'standing' }
  | { kind: 'planets' }
  | { kind: 'stats' }
  | { kind: 'history' }
  | { kind: 'rules' }
  | { kind: 'menu' };

export function GameScreen() {
  const game = useApp((s) => s.game) as GameState;
  const viewerId = useApp((s) => s.viewerId);
  const handoffFor = useApp((s) => s.handoffFor);
  const busy = useApp((s) => s.busy);
  const settings = useApp((s) => s.settings);
  const spectate = useApp((s) => s.spectate);
  const eliminatedNotice = useApp((s) => s.eliminatedNotice);

  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  const [showGrid, setShowGrid] = useState(settings.showGrid);
  const [showRoutes, setShowRoutes] = useState(settings.showRoutes);
  const [highlightFleet, setHighlightFleet] = useState<string | null>(null);
  const [gameOverOpen, setGameOverOpen] = useState(true);
  const galaxy = useRef<GalaxyHandle | null>(null);

  useEffect(() => setShowGrid(settings.showGrid), [settings.showGrid]);
  useEffect(() => setShowRoutes(settings.showRoutes), [settings.showRoutes]);
  // Reset transient UI when the acting player or game changes.
  useEffect(() => {
    setOverlay({ kind: 'none' });
    setHighlightFleet(null);
  }, [viewerId, game.id]);
  useEffect(() => {
    if (game.phase === 'finished') setGameOverOpen(true);
  }, [game.phase, game.id]);

  const spectator = viewerId === null && spectatorAllowed(game);
  const canShow = viewerId !== null || spectator;
  const view = useMemo(() => buildView(game, viewerId), [game, viewerId]);
  const me = viewerId ? playerById(game, viewerId) : null;
  const planning = !!me && game.phase === 'planning' && !game.committed.includes(me.id);

  // ------------------------------------------------------------ map data
  const mapData = useMemo(() => {
    let selectedId: string | null = null;
    let secondaryId: string | null = null;
    let highlightIds: Set<string> | null = null;
    switch (overlay.kind) {
      case 'planet':
        selectedId = overlay.id;
        break;
      case 'send':
        selectedId = overlay.originId;
        secondaryId = overlay.destId;
        if (!overlay.destId) highlightIds = new Set(view.planets.filter((p) => p.id !== overlay.originId).map((p) => p.id));
        break;
      case 'standing':
        selectedId = overlay.originId;
        secondaryId = overlay.destId;
        break;
      case 'distance':
      case 'combat':
        selectedId = overlay.a;
        secondaryId = overlay.b;
        break;
    }
    const pendingLines = [
      ...view.pendingOrders.map((o) => ({ id: o.id, fromId: o.originId, toId: o.destinationId, color: COLOR_HEX[me?.color ?? 'orange'], ships: o.ships })),
      ...(showRoutes
        ? view.standingOrders.filter((s) => s.active).map((s) => ({ id: s.id, fromId: s.originId, toId: s.destinationId, color: COLOR_HEX[me?.color ?? 'orange'], ships: s.ships, standing: true }))
        : []),
    ];
    return renderData(view, { selectedId, secondaryId, highlightIds, pendingLines, highlightFleetId: highlightFleet, showGrid, showRoutes, animations: settings.animations });
  }, [view, overlay, showGrid, showRoutes, highlightFleet, settings.animations, me?.color]);

  // ------------------------------------------------------------ map taps
  const onTap = (id: string | null) => {
    setHighlightFleet(null);
    switch (overlay.kind) {
      case 'none':
      case 'planet':
        setOverlay(id ? { kind: 'planet', id } : { kind: 'none' });
        return;
      case 'send':
        if (id && id !== overlay.originId) setOverlay({ ...overlay, destId: id });
        return;
      case 'standing': {
        if (!id) return;
        const p = view.planets.find((x) => x.id === id);
        if (!overlay.originId && !overlay.editId && p?.ownerId === viewerId) setOverlay({ ...overlay, originId: id });
        else if (id !== overlay.originId) setOverlay({ ...overlay, destId: id });
        return;
      }
      case 'distance':
      case 'combat': {
        if (!id) return;
        const next = { ...overlay, [overlay.active]: id } as typeof overlay;
        const other = overlay.active === 'a' ? 'b' : 'a';
        if (!next[other]) next.active = other;
        setOverlay(next);
        return;
      }
    }
  };

  const openSend = (originId: string, destId: string | null = null, ships?: number) => {
    if (!viewerId) return;
    const avail = availableShips(game, originId, viewerId);
    setOverlay({ kind: 'send', originId, destId, ships: ships ?? Math.max(avail > 0 ? 1 : 0, Math.floor(avail / 2)) });
  };
  const locate = (planetId: string) => {
    setOverlay({ kind: 'planet', id: planetId });
    setTimeout(() => galaxy.current?.centerOn(planetId, true), 30);
  };
  const showFleet = (f: Fleet) => {
    setOverlay({ kind: 'none' });
    setHighlightFleet(f.id);
    setTimeout(() => galaxy.current?.showRoute(f.originId, f.destinationId), 30);
  };

  // ------------------------------------------------------------ turn report
  const report = me && !handoffFor && game.phase === 'planning' && (game.reportSeen[me.id] ?? 0) < game.turn ? reportEvents(game, me.id) : [];
  const handoffPlayer = handoffFor ? playerById(game, handoffFor) : null;

  if (handoffPlayer) {
    return <Handoff name={handoffPlayer.name} color={COLOR_HEX[handoffPlayer.color]} onContinue={acknowledgeHandoff} />;
  }

  const planetsOwned = me ? view.planets.filter((p) => p.ownerId === me.id).length : 0;
  const production = me ? view.planets.filter((p) => p.ownerId === me.id).reduce((s, p) => s + (p.production ?? 0), 0) : 0;
  const fullPanel = ['fleets', 'planets', 'stats', 'history'].includes(overlay.kind);
  const closeOverlay = () => setOverlay({ kind: 'none' });

  return (
    <main className="screen game">
      <header className="topbar">
        <IconButton icon="menu" label="Menu" onClick={() => setOverlay({ kind: 'menu' })} />
        <button type="button" className="topbar-player" onClick={() => setOverlay({ kind: 'stats' })}>
          {me ? (
            <>
              <PlayerLogo name={me.name} color={me.color} size={28} />
              <span className="tp-text">
                <strong>{me.name}</strong>
                <small>
                  Turn {game.turn}
                  {game.rules.turnLimit ? ` of ${game.rules.turnLimit}` : ''}
                </small>
              </span>
            </>
          ) : (
            <span className="tp-text">
              <strong>{game.phase === 'finished' ? 'Game over' : 'Spectating'}</strong>
              <small>Turn {game.turn}</small>
            </span>
          )}
        </button>
        {me && (
          <div className="topbar-stats">
            <span title="Planets owned">
              <Icon name="planet" size={16} />
              {planetsOwned}
            </span>
            <span title="Production per turn">
              <Icon name="plus" size={14} />
              {production}
            </span>
          </div>
        )}
      </header>

      <div className="map-area">
        {canShow ? (
          <GalaxyView data={mapData} cameraKey={`game-${game.id}`} onTap={onTap} onReady={(h) => (galaxy.current = h)} />
        ) : (
          <div className="map-hidden" />
        )}
        <div className="map-tools">
          <IconButton icon="fit" label="Fit galaxy" onClick={() => galaxy.current?.fit()} />
          <IconButton icon="grid" label="Toggle grid" className={showGrid ? 'on' : ''} onClick={() => setShowGrid(!showGrid)} />
          <IconButton icon="route" label="Toggle fleet routes" className={showRoutes ? 'on' : ''} onClick={() => setShowRoutes(!showRoutes)} />
        </div>
        {busy && (
          <div className="busy-pill" role="status">
            <span className="spinner" />
            {busy}
          </div>
        )}
        {me && view.committed && game.phase === 'planning' && !busy && <div className="busy-pill">Waiting for other players</div>}

        {overlay.kind === 'planet' && (
          <PlanetSheet
            game={game}
            view={view}
            planetId={overlay.id}
            onClose={closeOverlay}
            onSend={() => openSend(overlay.id)}
            onStanding={() => setOverlay({ kind: 'standing', originId: overlay.id, destId: null, ships: 5 })}
            onDistance={() => setOverlay({ kind: 'distance', a: overlay.id, b: null, active: 'b' })}
            onCombat={() => {
              const p = view.planets.find((x) => x.id === overlay.id);
              const mine = p?.ownerId === viewerId;
              setOverlay({ kind: 'combat', mode: 'planets', a: mine ? overlay.id : null, b: mine ? null : overlay.id, active: mine ? 'b' : 'a' });
            }}
          />
        )}
        {overlay.kind === 'send' && planning && (
          <FleetOrderSheet
            game={game}
            view={view}
            originId={overlay.originId}
            destId={overlay.destId}
            ships={overlay.ships}
            editOrderId={overlay.editOrderId}
            onChange={(p) => setOverlay({ ...overlay, ...p })}
            onClose={() => setOverlay({ kind: 'planet', id: overlay.originId })}
            onDone={() => setOverlay({ kind: 'planet', id: overlay.originId })}
          />
        )}
        {overlay.kind === 'standing' && planning && (
          <StandingOrderSheet
            game={game}
            view={view}
            originId={overlay.originId}
            destId={overlay.destId}
            ships={overlay.ships}
            editId={overlay.editId}
            onChange={(p) => setOverlay({ ...overlay, ...p })}
            onClose={closeOverlay}
            onDone={() => setOverlay(overlay.editId ? { kind: 'fleets', tab: 'standing' } : { kind: 'none' })}
          />
        )}
        {overlay.kind === 'distance' && (
          <DistanceSheet
            view={view}
            a={overlay.a}
            b={overlay.b}
            active={overlay.active}
            onChange={(p) => setOverlay({ ...overlay, ...p })}
            onClose={closeOverlay}
            onSend={(o, d) => openSend(o, d)}
          />
        )}
        {overlay.kind === 'combat' && (
          <CombatSheet
            game={game}
            view={view}
            mode={overlay.mode}
            a={overlay.a}
            b={overlay.b}
            active={overlay.active}
            onChange={(p) => setOverlay({ ...overlay, ...p })}
            onClose={closeOverlay}
            onSend={(o, d, n) => openSend(o, d, n)}
          />
        )}
      </div>

      {spectator && game.phase === 'planning' ? (
        <nav className="bottomnav spectate-bar">
          <IconButton icon={spectate.running ? 'pause' : 'play'} label={spectate.running ? 'Pause' : 'Play'} className="on" onClick={() => setSpectateRunning(!spectate.running)} />
          <IconButton icon="step" label="Advance one turn" disabled={spectate.running || !!busy} onClick={spectateStep} />
          <div className="speed">
            {SPECTATE_SPEEDS.map((s, i) => (
              <button key={s.label} type="button" className={spectate.speed === i ? 'on' : ''} onClick={() => setSpectateSpeed(i)}>
                {s.label}
              </button>
            ))}
          </div>
          <IconButton icon="chart" label="Statistics" onClick={() => setOverlay({ kind: 'stats' })} />
        </nav>
      ) : (
        <nav className="bottomnav">
          <button type="button" onClick={() => setOverlay({ kind: 'planets' })} disabled={!me}>
            <Icon name="planet" />
            <span>Planets</span>
          </button>
          <button type="button" onClick={() => setOverlay({ kind: 'distance', a: null, b: null, active: 'a' })}>
            <Icon name="ruler" />
            <span>Distance</span>
          </button>
          <button type="button" onClick={() => setOverlay({ kind: 'combat', mode: 'planets', a: null, b: null, active: 'a' })}>
            <Icon name="combat" />
            <span>Combat</span>
          </button>
          <button type="button" onClick={() => setOverlay({ kind: 'fleets', tab: 'transit' })} disabled={!me}>
            <Icon name="fleet" />
            <span>Fleets</span>
            {view.pendingOrders.length > 0 && <i className="badge">{view.pendingOrders.length}</i>}
          </button>
          {game.phase === 'finished' ? (
            <button type="button" className="end-turn" onClick={() => setGameOverOpen(true)}>
              <Icon name="trophy" />
              <span>Results</span>
            </button>
          ) : (
            <button type="button" className="end-turn" disabled={!planning || !!busy} onClick={endTurn}>
              <Icon name={busy ? 'history' : 'endTurn'} />
              <span>End Turn</span>
            </button>
          )}
        </nav>
      )}

      {fullPanel && overlay.kind === 'fleets' && me && (
        <FleetCommand
          game={game}
          view={view}
          tab={overlay.tab}
          onTab={(tab) => setOverlay({ kind: 'fleets', tab })}
          onClose={closeOverlay}
          onShowFleet={showFleet}
          onEditOrder={(id) => {
            const o = game.pendingOrders.find((x) => x.id === id);
            if (o) setOverlay({ kind: 'send', originId: o.originId, destId: o.destinationId, ships: o.ships, editOrderId: o.id });
          }}
          onEditStanding={(id) => {
            const s = game.standingOrders.find((x) => x.id === id);
            if (s) setOverlay({ kind: 'standing', originId: s.originId, destId: s.destinationId, ships: s.ships, editId: s.id });
          }}
          onNewStanding={() => setOverlay({ kind: 'standing', originId: null, destId: null, ships: 5 })}
        />
      )}
      {overlay.kind === 'planets' && me && (
        <PlanetsScreen
          game={game}
          view={view}
          onClose={closeOverlay}
          onLocate={locate}
          onDetails={(id) => setOverlay({ kind: 'planet', id })}
          onSend={(id) => openSend(id)}
          onStanding={(id) => setOverlay({ kind: 'standing', originId: id, destId: null, ships: 5 })}
          onCombat={(id) => setOverlay({ kind: 'combat', mode: 'planets', a: id, b: null, active: 'b' })}
        />
      )}
      {overlay.kind === 'stats' && <GameStatsScreen game={game} view={view} onClose={closeOverlay} />}
      {overlay.kind === 'history' && <TurnHistoryScreen game={game} view={view} onClose={closeOverlay} onLocate={locate} />}
      {overlay.kind === 'rules' && <RulesSheet game={game} onClose={closeOverlay} />}
      {overlay.kind === 'menu' && <InGameMenu game={game} canSurrender={!!me && game.phase === 'planning'} onClose={closeOverlay} onOpen={(k) => setOverlay({ kind: k } as Overlay)} />}

      {report.length > 0 && overlay.kind === 'none' && me && (
        <TurnReport
          events={report}
          turn={game.turn}
          onLocate={(id) => {
            markReportSeen(me.id);
            locate(id);
          }}
          onDismiss={() => markReportSeen(me.id)}
        />
      )}
      {game.phase === 'finished' && gameOverOpen && overlay.kind !== 'stats' && (
        <GameOver game={game} view={view} onClose={() => setGameOverOpen(false)} onStats={() => setOverlay({ kind: 'stats' })} />
      )}
      {eliminatedNotice && <EliminatedDialog name={playerById(game, eliminatedNotice)?.name ?? 'You'} />}
    </main>
  );
}

function InGameMenu({ game, canSurrender, onClose, onOpen }: { game: GameState; canSurrender: boolean; onClose: () => void; onOpen: (k: 'stats' | 'history' | 'rules') => void }) {
  const item = (icon: Parameters<typeof Icon>[0]['name'], label: string, action: () => void, danger = false, disabled = false) => (
    <button type="button" className={`menu-item ${danger ? 'danger' : ''}`} onClick={action} disabled={disabled}>
      <Icon name={icon} size={20} />
      <span>{label}</span>
    </button>
  );
  return (
    <Sheet title="Menu" subtitle={`${game.name} · Turn ${game.turn}`} onClose={onClose} modal>
      <div className="menu-list">
        {item('play', 'Resume', onClose)}
        {item('save', 'Save Game', async () => {
          const ok = await repo.saveGame(game).catch(() => null);
          await repo.flush();
          toast(ok === null ? 'Could not save.' : 'Game saved.', ok === null ? 'error' : 'success');
          onClose();
        })}
        {item('copy', 'Save As', () =>
          promptText({
            title: 'Save as new game',
            label: 'Name',
            initial: `${game.name} copy`,
            confirmLabel: 'Save',
            onSubmit: async (name) => {
              const copy = await repo.saveCopy(game, name);
              toast(`Saved as ${copy.name}. You are now playing the copy.`, 'success');
              await openGame(copy);
            },
          }),
        )}
        {item('load', 'Load Game', () => setState({ screen: 'load', loadReturn: 'game' }))}
        {item('chart', 'Game Statistics', () => onOpen('stats'))}
        {item('history', 'Turn History', () => onOpen('history'))}
        {item('rules', 'Game Rules', () => onOpen('rules'))}
        {item('settings', 'Settings', () => setState({ settingsOpen: true }))}
        {item(
          'flag',
          'Surrender',
          () =>
            confirmAction({
              title: 'Surrender?',
              message: 'Your planets become neutral and your fleets and standing orders are removed. This cannot be undone.',
              confirmLabel: 'Surrender',
              danger: true,
              onConfirm: () => {
                onClose();
                surrenderCurrent();
              },
            }),
          true,
          !canSurrender,
        )}
        {item('exit', 'Return to Main Menu', () => void leaveToMenu())}
      </div>
      <p className="muted small center">Progress is saved automatically. {num(game.planets.length)} planets · {game.players.length} players</p>
    </Sheet>
  );
}
