import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_RULES, FLEET_SPEED, GALAXY_LIMITS, PLAYER_LIMITS, TURN_LIMIT } from '../../engine/config';
import { COLOR_HEX, COLOR_LABEL, PLAYER_COLORS, type PlayerColor } from '../../engine/data/colors';
import { SPECIES } from '../../engine/data/species';
import { generateGalaxy, recommendedGalaxy, validateGalaxyParams, type GalaxyField } from '../../engine/galaxy';
import { createGame } from '../../engine/game';
import { buildView } from '../../engine/intel';
import { defaultPlayerSetups, makePlayerSetup, validatePlayerSetups } from '../../engine/players';
import { randomSeed } from '../../engine/rng';
import type { Difficulty, GameRules, PlayerSetup } from '../../engine/types';
import { go, repo, startNewGame, toast } from '../controller';
import { Button, IconButton, PlayerLogo, Segmented, Select, Stepper, Toggle } from '../components/common';
import { GalaxyView } from '../galaxy/GalaxyView';
import { renderData } from '../galaxy/data';
import { Icon } from '../icons';
import { useApp } from '../store';

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

export function NewGame() {
  const settings = useApp((s) => s.settings);
  const [name, setName] = useState('');
  const [players, setPlayers] = useState<PlayerSetup[]>(() => defaultPlayerSetups());
  const rec0 = recommendedGalaxy(PLAYER_LIMITS.default);
  const [width, setWidth] = useState(rec0.width);
  const [height, setHeight] = useState(rec0.height);
  const [planets, setPlanets] = useState(rec0.planets);
  const [customGalaxy, setCustomGalaxy] = useState(false);
  const [rules, setRules] = useState<GameRules>({ ...DEFAULT_RULES });
  const [limitDraft, setLimitDraft] = useState<number>(TURN_LIMIT.suggested);
  const [seed, setSeed] = useState(() => randomSeed());
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    repo.peekGameName().then((n) => setName((cur) => cur || n)).catch(() => setName('Hyperlane 001'));
  }, []);

  // Suggested galaxy follows the player count unless customised.
  useEffect(() => {
    if (customGalaxy) return;
    const r = recommendedGalaxy(players.length);
    setWidth(r.width);
    setHeight(r.height);
    setPlanets(r.planets);
  }, [players.length, customGalaxy]);

  const galaxyIssues = validateGalaxyParams({ width, height, planetCount: planets, playerCount: players.length });
  const issueFor = (f: GalaxyField) => galaxyIssues.find((i) => i.field === f);
  const playerIssues = validatePlayerSetups(players);

  const generated = useMemo(() => {
    if (galaxyIssues.length) return null;
    return generateGalaxy({ width, height, planetCount: planets, playerCount: players.length, balanced: rules.balancedStarts, seed });
  }, [width, height, planets, players.length, rules.balancedStarts, seed, galaxyIssues.length]);

  const preview = useMemo(() => {
    if (!generated || !generated.ok) return null;
    const state = createGame({ name: name || 'Preview', players, rules, galaxy: generated.galaxy, id: 'preview', now: 0 });
    return renderData(buildView(state, null), {
      showGrid: settings.showGrid,
      showRoutes: false,
      animations: settings.animations,
      pendingLines: [],
      hideNeutralShips: rules.fogOfWar,
    });
  }, [generated, players, rules, name, settings.showGrid, settings.animations]);

  const update = (id: string, patch: Partial<PlayerSetup>) => setPlayers((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const setColor = (id: string, color: PlayerColor) =>
    setPlayers((ps) => {
      const me = ps.find((p) => p.id === id) as PlayerSetup;
      // Picking a colour already used swaps the two players' colours.
      return ps.map((p) => (p.id === id ? { ...p, color } : p.color === color ? { ...p, color: me.color } : p));
    });
  const setSpecies = (id: string, species: string) =>
    setPlayers((ps) => ps.map((p) => (p.id === id ? { ...p, species, name: p.name === p.species ? species : p.name } : p)));
  const galaxyEdit = (fn: (v: number) => void) => (v: number) => {
    setCustomGalaxy(true);
    fn(v);
  };
  const resetGalaxy = () => {
    const r = recommendedGalaxy(players.length);
    setWidth(r.width);
    setHeight(r.height);
    setPlanets(r.planets);
    setCustomGalaxy(false);
  };

  const canStart = !!preview && playerIssues.length === 0 && galaxyIssues.length === 0 && !!name.trim() && !starting;
  const start = async () => {
    if (!generated || !generated.ok || !canStart) return;
    setStarting(true);
    try {
      const state = createGame({ name: name.trim(), players, rules, galaxy: generated.galaxy });
      await startNewGame(state);
    } catch (e) {
      toast((e as Error).message, 'error');
      setStarting(false);
    }
  };

  return (
    <main className="screen page new-game">
      <header className="page-head">
        <IconButton icon="back" label="Back" onClick={() => go('menu')} />
        <h1>New Game</h1>
        <span className="head-spacer" />
      </header>
      <div className="page-body">
        <section className="form-section">
          <h3 className="section-title">Game details</h3>
          <label className="field">
            <span>Game name</span>
            <input value={name} maxLength={40} onChange={(e: any) => setName(e.target.value)} />
          </label>
        </section>

        <section className="form-section">
          <div className="section-head">
            <h3 className="section-title">Players</h3>
            <span className="muted small">
              {players.length} of {PLAYER_LIMITS.max}
            </span>
          </div>
          {players.map((p, i) => {
            const usedSpecies = new Set(players.filter((x) => x.id !== p.id).map((x) => x.species));
            const speciesOptions = SPECIES.filter((s) => !usedSpecies.has(s) || s === p.species);
            const issue = playerIssues.find((x) => x.playerId === p.id);
            return (
              <div key={p.id} className={`player-card ${issue ? 'has-issue' : ''}`}>
                <div className="player-row">
                  <PlayerLogo name={p.name || p.species} color={p.color} size={36} />
                  <input className="name-input" value={p.name} maxLength={24} aria-label={`Player ${i + 1} name`} onChange={(e: any) => update(p.id, { name: e.target.value })} />
                  <IconButton
                    icon="trash"
                    label="Remove player"
                    disabled={players.length <= PLAYER_LIMITS.min}
                    onClick={() => setPlayers((ps) => ps.filter((x) => x.id !== p.id))}
                  />
                </div>
                <div className="player-grid">
                  <Select
                    label="Species"
                    value={SPECIES.includes(p.species) ? p.species : ''}
                    placeholder={p.species}
                    options={speciesOptions.map((s) => ({ value: s, label: s }))}
                    onChange={(v) => setSpecies(p.id, v)}
                  />
                  <Segmented
                    small
                    value={p.isHuman ? 'human' : 'ai'}
                    options={[
                      { value: 'human', label: 'Human' },
                      { value: 'ai', label: 'AI' },
                    ]}
                    onChange={(v) => update(p.id, { isHuman: v === 'human' })}
                  />
                  {!p.isHuman && <Select label="AI difficulty" value={p.difficulty} options={DIFFICULTIES} onChange={(v) => update(p.id, { difficulty: v })} />}
                </div>
                <div className="swatches" role="radiogroup" aria-label="Colour">
                  {PLAYER_COLORS.map((c) => {
                    const owner = players.find((x) => x.color === c && x.id !== p.id);
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={p.color === c}
                        aria-label={`${COLOR_LABEL[c]}${owner ? ` (swap with ${owner.name})` : ''}`}
                        className={`swatch ${p.color === c ? 'on' : ''} ${owner ? 'taken' : ''}`}
                        style={{ background: COLOR_HEX[c] }}
                        onClick={() => setColor(p.id, c)}
                      />
                    );
                  })}
                </div>
                {issue && <p className="field-error">{issue.message}</p>}
              </div>
            );
          })}
          <Button icon="plus" disabled={players.length >= PLAYER_LIMITS.max} onClick={() => setPlayers((ps) => [...ps, makePlayerSetup(ps, false, Math.random)])}>
            Add player
          </Button>
          {playerIssues.filter((x) => !x.playerId).map((x) => (
            <p key={x.message} className="field-error">
              {x.message}
            </p>
          ))}
          {!players.some((p) => p.isHuman) && <p className="muted small">All players are AI: you will spectate the game.</p>}
        </section>

        <section className="form-section">
          <div className="section-head">
            <h3 className="section-title">Galaxy</h3>
            <button type="button" className="link-btn" onClick={resetGalaxy} disabled={!customGalaxy}>
              Reset to recommended
            </button>
          </div>
          <div className="field-row">
            <span>Width</span>
            <Stepper label="Width" value={width} min={GALAXY_LIMITS.minWidth} max={GALAXY_LIMITS.maxWidth} onChange={galaxyEdit(setWidth)} invalid={!!issueFor('width')} />
          </div>
          <div className="field-row">
            <span>Height</span>
            <Stepper label="Height" value={height} min={GALAXY_LIMITS.minHeight} max={GALAXY_LIMITS.maxHeight} onChange={galaxyEdit(setHeight)} invalid={!!issueFor('height')} />
          </div>
          <div className="field-row">
            <span>Planets</span>
            <Stepper label="Planets" value={planets} min={players.length} max={GALAXY_LIMITS.maxPlanets} onChange={galaxyEdit(setPlanets)} invalid={!!issueFor('planets')} />
          </div>
          {galaxyIssues.map((i) => (
            <p key={i.message} className="field-error">
              {i.message}
            </p>
          ))}
          {!customGalaxy && <p className="muted small">Recommended for {players.length} players.</p>}
        </section>

        <section className="form-section">
          <h3 className="section-title">Game rules</h3>
          <div className="group">
            <Toggle icon="eye" label="Fog of war" hint="Hide enemy fleets and unexplored planets" checked={rules.fogOfWar} onChange={(v) => setRules({ ...rules, fogOfWar: v })} />
            <Toggle icon="target" label="Balanced starting positions" checked={rules.balancedStarts} onChange={(v) => setRules({ ...rules, balancedStarts: v })} />
            <div className="row">
              <Icon name="fleet" size={20} className="row-icon" />
              <span className="row-label">
                Fleet speed<small>Grid units per turn</small>
              </span>
              <Stepper label="Fleet speed" value={rules.fleetSpeed} min={FLEET_SPEED.min} max={FLEET_SPEED.max} onChange={(v) => setRules({ ...rules, fleetSpeed: v })} />
            </div>
            <Toggle
              icon="flag"
              label="Turn limit"
              hint={rules.turnLimit === null ? 'Unlimited' : `Game ends after ${rules.turnLimit} turns`}
              checked={rules.turnLimit !== null}
              onChange={(v) => setRules({ ...rules, turnLimit: v ? limitDraft : null })}
            />
            {rules.turnLimit !== null && (
              <div className="row">
                <span className="row-label indent">Turns</span>
                <Stepper
                  label="Turn limit"
                  value={rules.turnLimit}
                  min={TURN_LIMIT.min}
                  max={TURN_LIMIT.max}
                  step={5}
                  onChange={(v) => {
                    setLimitDraft(v);
                    setRules({ ...rules, turnLimit: v });
                  }}
                />
              </div>
            )}
          </div>
        </section>

        <section className="form-section">
          <div className="section-head">
            <h3 className="section-title">Galaxy preview</h3>
            <Button icon="refresh" onClick={() => setSeed(randomSeed())}>
              Regenerate
            </Button>
          </div>
          <div className="preview-box">
            {preview ? (
              <GalaxyView data={preview} cameraKey={`preview-${seed}-${width}-${height}`} onTap={() => undefined} />
            ) : (
              <div className="preview-empty">{generated && !generated.ok ? generated.issue.message : 'Adjust the galaxy settings to see a preview.'}</div>
            )}
          </div>
          {preview && (
            <div className="legend">
              {players.map((p) => (
                <span key={p.id} className="legend-item">
                  <i style={{ background: COLOR_HEX[p.color] }} />
                  {p.name}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
      <footer className="page-foot">
        <Button variant="primary" icon="play" className="wide" disabled={!canStart} onClick={start}>
          Start Game
        </Button>
      </footer>
    </main>
  );
}
