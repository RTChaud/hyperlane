import { DialogHost } from './components/common';
import { GameScreen } from './game/GameScreen';
import { Career } from './screens/Career';
import { LoadGame } from './screens/LoadGame';
import { MainMenu } from './screens/MainMenu';
import { NewGame } from './screens/NewGame';
import { SettingsSheet } from './screens/SettingsSheet';
import { useApp } from './store';

export function App() {
  const screen = useApp((s) => s.screen);
  const hasGame = useApp((s) => !!s.game);
  return (
    <div className="app">
      {screen === 'menu' && <MainMenu />}
      {screen === 'newGame' && <NewGame />}
      {screen === 'load' && <LoadGame />}
      {screen === 'career' && <Career />}
      {screen === 'game' && hasGame && <GameScreen />}
      <SettingsSheet />
      <DialogHost />
    </div>
  );
}
