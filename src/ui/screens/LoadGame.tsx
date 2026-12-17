import { useEffect, useState } from 'react';
import type { SaveRecord } from '../../storage/backend';
import { fileStamp, importFromFile, loadAndOpen, refreshContinue, repo, safeFileName, shareOrDownload, toast } from '../controller';
import { dateTime } from '../format';
import { Icon } from '../icons';
import { Button, confirmAction, Empty, IconButton, promptText } from '../components/common';
import { getState, setState } from '../store';

export function LoadGame() {
  const [games, setGames] = useState<SaveRecord[] | null>(null);
  const reload = async () => {
    setGames(await repo.listGames());
    await refreshContinue();
  };
  useEffect(() => {
    void reload();
  }, []);
  const back = () => setState({ screen: getState().loadReturn === 'game' && getState().game ? 'game' : 'menu' });

  return (
    <main className="screen page">
      <header className="page-head">
        <IconButton icon="back" label="Back" onClick={back} />
        <h1>Load Game</h1>
        <IconButton
          icon="upload"
          label="Import game"
          onClick={async () => {
            if (await importFromFile()) await reload();
          }}
        />
      </header>
      <div className="page-body">
        {games === null && <div className="loading">Loading saves</div>}
        {games && games.length === 0 && <Empty icon="load" title="No saved games" text="Start a new game, or import a save file." />}
        {games?.map((g) => (
          <article key={g.id} className="save-card">
            <button type="button" className="save-main" onClick={() => loadAndOpen(g.id)}>
              <div className="save-title">
                <strong>{g.name}</strong>
                <span className={`chip ${g.summary.status === 'Finished' ? 'chip-muted' : 'chip-accent'}`}>{g.summary.status}</span>
              </div>
              <div className="save-meta">
                <span>Turn {g.summary.turn}</span>
                <span>
                  {g.summary.remaining}/{g.summary.players} players
                </span>
                <span>{g.summary.planets} planets</span>
              </div>
              <div className="save-date">Last played {dateTime(g.updatedAt)}</div>
            </button>
            <div className="save-actions">
              <Button variant="primary" icon={g.summary.status === 'Finished' ? 'eye' : 'play'} onClick={() => loadAndOpen(g.id)}>
                {g.summary.status === 'Finished' ? 'View' : 'Resume'}
              </Button>
              <IconButton
                icon="edit"
                label="Rename"
                onClick={() =>
                  promptText({
                    title: 'Rename game',
                    label: 'Name',
                    initial: g.name,
                    confirmLabel: 'Rename',
                    onSubmit: async (v) => {
                      await repo.renameGame(g.id, v);
                      await reload();
                    },
                  })
                }
              />
              <IconButton
                icon="copy"
                label="Duplicate"
                onClick={async () => {
                  await repo.duplicateGame(g.id);
                  toast('Game duplicated.', 'success');
                  await reload();
                }}
              />
              <IconButton
                icon="download"
                label="Export"
                onClick={async () => {
                  const data = await repo.exportGame(g.id);
                  if (data) await shareOrDownload(`${safeFileName(g.name)}-${fileStamp()}.json`, data);
                }}
              />
              <IconButton
                icon="trash"
                label="Delete"
                className="danger"
                onClick={() =>
                  confirmAction({
                    title: 'Delete saved game?',
                    message: `"${g.name}" will be permanently deleted. Career statistics are kept.`,
                    confirmLabel: 'Delete',
                    danger: true,
                    onConfirm: async () => {
                      await repo.deleteGame(g.id);
                      if (getState().game?.id === g.id) setState({ game: null, loadReturn: 'menu' });
                      await reload();
                    },
                  })
                }
              />
            </div>
          </article>
        ))}
        {games && games.length > 0 && (
          <p className="muted small center">
            <Icon name="info" size={14} /> Games save automatically after every action.
          </p>
        )}
      </div>
    </main>
  );
}
