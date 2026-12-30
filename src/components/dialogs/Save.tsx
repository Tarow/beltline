import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';
import { FileButton } from '../ui/FileButton';

/** Uploading a save, which shows what stands already behind every plan. */
export function Save({ save }: { save: Part<'save'> }) {
  const { known, isShared } = save;
  return (
    <Dialog title="Your save" width={520} scrolls>
      <div class="dialog-page save-info">
        {known && (
          <p>
            <b>{known.name}</b>
            <span class="block soft small">{known.text}</span>
          </p>
        )}
        <p>
          {known
            ? 'Upload a newer one after building something. Your plans stay where they are.'
            : 'Upload a save of your game to see your factories and tracks on the map, and which nodes still have something left. Your recipes, belts, pipes and miners are set from it too.'}
        </p>
        <p class="soft small">
          {isShared
            ? 'It is read here in your browser. The others see your factories, but the file itself is not sent.'
            : 'It is read here in your browser and never sent anywhere.'}
        </p>
        <p class="soft small">
          Saves are files that end in .sav. On Windows they are in
          <br />
          <code>%LOCALAPPDATA%\FactoryGame\Saved\SaveGames</code>
          <br />
          On a server, the server settings in the game can download one.
        </p>
        {save.error && (
          <p role="alert" class="open-error">
            {save.error}
          </p>
        )}
        <div class="file-row">
          <span class="soft" role="status">
            {save.isReading ? 'Reading it. This can take a few seconds.' : ''}
          </span>
          {save.remove && !save.isReading && (
            <button type="button" class="filled" onClick={save.remove}>
              Remove
            </button>
          )}
          <FileButton
            label={known ? 'Choose a newer save' : 'Choose a save'}
            accept=".sav"
            isPrimary
            isBusy={save.isReading}
            onPick={save.open}
          />
        </div>
      </div>
    </Dialog>
  );
}
