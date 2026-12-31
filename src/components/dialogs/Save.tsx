import type { Part } from '../../view';
import { MAX_NAME } from '../../plan/content';
import { textOf } from '../ui/events';
import { Dialog } from '../ui/Dialog';
import { FileButton } from '../ui/FileButton';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import { Problem } from '../ui/Problem';

type SaveView = Part<'save'>;

export function Save({ save }: { save: SaveView }) {
  if (save.review) return <Review review={save.review} />;
  if (save.pick) return <Pick pick={save.pick} />;
  return (
    <Dialog title="Import from a save" width={520} scrolls>
      <div class="dialog-page save-info">
        <p>
          Sets the alternate recipes you have unlocked, and your best miner, belt and pipe. Then you pick which of your
          factories to add. Your plans stay as they are.
        </p>
        <p class="soft small">The file is read here in your browser and never sent anywhere.</p>
        <p class="soft small">
          Saves are files that end in .sav. On Windows they are in
          <br />
          <code>%LOCALAPPDATA%\FactoryGame\Saved\SaveGames</code>
          <br />
          On a server, the server settings in the game can download one.
        </p>
        <Problem text={save.error} />
        <div class="file-row">
          <span class="soft" role="status">
            {save.isReading ? 'Reading it. This can take a few seconds.' : ''}
          </span>
          <FileButton label="Choose a save" accept=".sav" isPrimary isBusy={save.isReading} onPick={save.open} />
        </div>
      </div>
    </Dialog>
  );
}

const Icons = ({ icons }: { icons: string[] }) => (
  <span class="found-icons">
    {icons.map((icon) => (
      <ItemIcon key={icon} at={icon} size={34} />
    ))}
  </span>
);

function Pick({ pick }: { pick: NonNullable<SaveView['pick']> }) {
  const { settings, all, rows, merge, next } = pick;
  return (
    <Dialog
      title="Which factories?"
      width={560}
      intro="What stands close together counts as one factory. Merge those that belong together."
    >
      {settings && (
        <p class="found-settings small">
          {settings.text}{' '}
          <button type="button" onClick={settings.undo}>
            Undo
          </button>
        </p>
      )}
      <div class="dialog-body found">
        {all && (
          <button type="button" class="ghost found-all" onClick={all.run}>
            {all.text}
          </button>
        )}
        {rows.map((row) => (
          <div key={row.id} class="found-row">
            <button type="button" class="ghost option" role="checkbox" aria-checked={row.isOn} onClick={row.toggle}>
              <span class="tick-box">{row.isOn && <Icon name="tick" />}</span>
              <Icons icons={row.icons} />
              <span class="grow">
                <span class="block strong tight">{row.name}</span>
                <span class="block small soft">{row.size}</span>
                {row.twin && <span class="block small soft">{row.twin}</span>}
              </span>
            </button>
            {row.split && (
              <button type="button" class="filled" onClick={row.split} aria-label={`Split ${row.name}`}>
                Split
              </button>
            )}
          </div>
        ))}
      </div>
      <div class="found-acts">
        {merge && (
          <button type="button" class="filled" onClick={merge}>
            Merge into one
          </button>
        )}
        <button type="button" class="primary" onClick={next ?? undefined} disabled={!next}>
          Review
        </button>
      </div>
    </Dialog>
  );
}

function Review({ review }: { review: NonNullable<SaveView['review']> }) {
  return (
    <Dialog
      title="Is this right?"
      width={560}
      intro="Each becomes a factory on the map, for what it makes now. You can change everything later."
    >
      <div class="dialog-body found">
        {review.rows.map((row) => (
          <div key={row.id} class="found-plan">
            <Icons icons={row.icons} />
            <div class="grow">
              <input
                type="text"
                class="name-field"
                value={row.name}
                maxLength={MAX_NAME}
                aria-label="Name"
                onInput={(e) => row.rename(textOf(e))}
              />
              <p class="small soft">{row.products}</p>
              {row.differences.length > 0 ? (
                <details class="small">
                  <summary>{row.summary}</summary>
                  <ul>
                    {row.differences.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p class="small soft">{row.summary}</p>
              )}
            </div>
          </div>
        ))}
      </div>
      <div class="found-acts">
        <button type="button" class="filled" onClick={review.back}>
          Back
        </button>
        <button type="button" class="primary" onClick={review.add}>
          {review.addText}
        </button>
      </div>
    </Dialog>
  );
}
