import { fileStamp, importFromFile, repo, shareOrDownload, toast, updateSettings } from '../controller';
import { Button, Sheet, Toggle } from '../components/common';
import { setState, useApp } from '../store';

export function SettingsSheet() {
  const open = useApp((s) => s.settingsOpen);
  const settings = useApp((s) => s.settings);
  if (!open) return null;
  const close = () => setState({ settingsOpen: false });
  return (
    <Sheet title="Settings" onClose={close} modal className="settings-sheet">
      <div className="group">
        <Toggle icon="sound" label="Sound" checked={settings.sound} onChange={(v) => updateSettings({ sound: v })} />
        <Toggle icon="sparkle" label="Animations" checked={settings.animations} onChange={(v) => updateSettings({ animations: v })} />
        <Toggle icon="grid" label="Show galaxy grid" hint="Default for every game" checked={settings.showGrid} onChange={(v) => updateSettings({ showGrid: v })} />
        <Toggle icon="route" label="Show fleet routes" hint="Default for every game" checked={settings.showRoutes} onChange={(v) => updateSettings({ showRoutes: v })} />
      </div>
      <h3 className="section-title">Data</h3>
      <p className="muted small">Back up every saved game, completed game record and setting to a file. Import it on another device to continue.</p>
      <div className="btn-row">
        <Button
          icon="download"
          onClick={async () => {
            try {
              await shareOrDownload(`hyperlane-backup-${fileStamp()}.json`, await repo.exportAll());
            } catch {
              toast('Export failed.', 'error');
            }
          }}
        >
          Export all data
        </Button>
        <Button icon="upload" onClick={() => void importFromFile()}>
          Import data
        </Button>
      </div>
      <p className="muted small version-line">Hyperlane 1.0</p>
    </Sheet>
  );
}
