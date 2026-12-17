import { go, loadAndOpen } from '../controller';
import { Icon } from '../icons';
import { IconButton } from '../components/common';
import { setState, useApp } from '../store';

export function MainMenu() {
  const continueId = useApp((s) => s.continueId);
  const ready = useApp((s) => s.ready);
  return (
    <main className="menu screen">
      <div className="menu-art" aria-hidden="true">
        <img src="icons/icon.png" alt="" />
        <div className="menu-art-fade" />
      </div>
      <IconButton icon="settings" label="Settings" className="menu-settings" onClick={() => setState({ settingsOpen: true })} />
      <div className="menu-content">
        <h1 className="wordmark">HYPERLANE</h1>
        <p className="tagline">Interstellar strategy</p>
        <nav className="menu-actions">
          <button type="button" className="menu-btn primary" disabled={!ready || !continueId} onClick={() => continueId && loadAndOpen(continueId)}>
            <Icon name="play" />
            <span>Continue</span>
          </button>
          <button type="button" className="menu-btn" onClick={() => go('newGame')}>
            <Icon name="plus" />
            <span>New Game</span>
          </button>
          <button type="button" className="menu-btn" onClick={() => setState({ screen: 'load', loadReturn: 'menu' })}>
            <Icon name="load" />
            <span>Load Game</span>
          </button>
          <button type="button" className="menu-btn" onClick={() => go('career')}>
            <Icon name="chart" />
            <span>Statistics</span>
          </button>
        </nav>
      </div>
    </main>
  );
}
