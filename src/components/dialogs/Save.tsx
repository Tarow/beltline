import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Item, Part } from '../../view';
import { MAX_NAME } from '../../plan/content';
import { FoundMap } from '../map/FoundMap';
import { textOf } from '../ui/events';
import { Dialog } from '../ui/Dialog';
import { FileButton } from '../ui/FileButton';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';
import { Problem } from '../ui/Problem';

type SaveView = Part<'save'>;
type PickView = NonNullable<SaveView['pick']>;
type ShownView = NonNullable<PickView['shown']>;

export function Save({ save }: { save: SaveView }) {
  if (save.pick) return <Pick pick={save.pick} />;
  return (
    <Dialog title="Import from a save" width={520} scrolls>
      <div class="dialog-page save-info">
        <p>
          Imports your unlocked recipes, best miner, belt and pipe, and the factories you pick. Your plans stay as they
          are.
        </p>
        {save.into && <p>{save.into}</p>}
        <p class="soft small">The save never leaves your browser.</p>
        <p class="soft small">
          Windows: <code>%LOCALAPPDATA%\FactoryGame\Saved\SaveGames</code>
          <br />
          Server: download it in the server settings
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

function Pick({ pick }: { pick: PickView }) {
  const { settings, all, rows, map, shown, isNarrow, listWidth, add } = pick;
  return (
    <Dialog title="Which factories?" width={pick.width}>
      <div class="found-body">
        {isNarrow && <FoundMap map={map} />}
        <div class="dialog-body found" style={{ width: `${listWidth}px` }}>
          {all && (
            <button type="button" class="ghost found-all" onClick={all.run}>
              {all.text}
            </button>
          )}
          {rows.map((row) => (
            <Row key={row.id} row={row}>
              {isNarrow && row.isShown && shown && <Shown shown={shown} />}
            </Row>
          ))}
        </div>
        {!isNarrow && (
          <div class="found-look">
            <FoundMap map={map} />
            <div class="dialog-body found-details">{shown && <Shown key={shown.id} shown={shown} />}</div>
          </div>
        )}
      </div>
      <div class="found-acts">
        {settings && (
          <p class="found-settings soft small">
            {settings.text}{' '}
            <button type="button" onClick={settings.undo}>
              Undo
            </button>
          </p>
        )}
        <button type="button" class="primary" onClick={add ?? undefined} disabled={!add}>
          {pick.addText}
        </button>
      </div>
    </Dialog>
  );
}

function Row({ row, children }: { row: Item<PickView['rows']>; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const { isShown } = row;
  // It can be picked on the map too.
  useEffect(() => {
    if (isShown) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [isShown]);
  return (
    <div class={`found-item ${isShown ? 'on' : ''}`} ref={ref}>
      <div class="found-row">
        <button
          type="button"
          class="ghost found-tick"
          role="checkbox"
          aria-checked={row.isOn}
          aria-label={row.name}
          onClick={row.toggle}
        >
          <span class="tick-box">{row.isOn && <Icon name="tick" />}</span>
        </button>
        <button
          type="button"
          class="ghost found-show"
          aria-pressed={isShown}
          aria-label={`Show ${row.name}, ${row.about}`}
          onClick={row.show}
        >
          <Icons icons={row.icons} />
          <span class="grow">
            <span class="block strong tight">{row.name}</span>
            <span class="block small clip">{row.makes}</span>
            <span class="block small soft">{row.about}</span>
            {row.twin && <span class="block small alert-text">{row.twin}</span>}
          </span>
        </button>
      </div>
      {children}
    </div>
  );
}

function Shown({ shown }: { shown: ShownView }) {
  return (
    <div class="found-shown">
      <div class="found-group">
        <input
          type="text"
          class="name-field"
          value={shown.name}
          placeholder={shown.plainName}
          maxLength={MAX_NAME}
          aria-label="Name"
          onInput={(e) => shown.rename(textOf(e))}
        />
        {shown.others.length > 0 && (
          <select
            aria-label="Merge with another factory"
            onChange={(e) => e.currentTarget.value && shown.merge(e.currentTarget.value)}
          >
            <option value="">Merge with…</option>
            {shown.others.map(({ id, text }) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        )}
        {shown.split && (
          <button type="button" class="filled" onClick={shown.split}>
            Split
          </button>
        )}
      </div>
      <div class="found-flows">
        <Amounts title="In /min" rows={shown.ins} />
        <Amounts title="Out /min" rows={shown.outs} />
      </div>
      <dl class="small">
        <dt class="soft">Machines</dt>
        <dd>{shown.machines}</dd>
        {shown.nodes && (
          <>
            <dt class="soft">Nodes</dt>
            <dd>{shown.nodes}</dd>
          </>
        )}
        {shown.differences.length > 0 && (
          <>
            <dt class="soft">Not as in the game</dt>
            <dd>
              {shown.differences.map((text) => (
                <span key={text} class="block">
                  {text}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function Amounts({ title, rows }: { title: string; rows: ShownView['ins'] }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3>{title}</h3>
      {rows.map((row) => (
        <div key={row.id} class="found-amount">
          <ItemIcon at={row.icon} size={24} />
          <span class="grow">
            <span class="split tight">
              <span>{row.name}</span>
              <span class="strong nowrap">{row.amount}</span>
            </span>
            {row.from && <span class="block soft small tight">From {row.from}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
