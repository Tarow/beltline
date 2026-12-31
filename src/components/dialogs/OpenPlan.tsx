import { useContext } from 'preact/hooks';
import type { Part } from '../../view';
import { PanelContext } from '../PanelContext';
import { Dialog } from '../ui/Dialog';
import { Problem } from '../ui/Problem';
import { TextInput } from '../ui/fields';
import { FileButton } from '../ui/FileButton';

export function OpenPlan({ openPlan }: { openPlan: Part<'openPlan'> }) {
  const { focus } = useContext(PanelContext);
  const file = (
    <div class="file-row">
      <span class="soft">
        {openPlan.isBackup ? 'A file that you saved from here.' : 'Or open a backup file, or a save of the game.'}
      </span>
      <FileButton label="Choose file" accept=".json,application/json,.sav" onPick={openPlan.openFile} />
    </div>
  );
  return (
    <Dialog title={openPlan.title} width={520} scrolls>
      <div class="dialog-page">
        {openPlan.isBackup && file}
        <p class="soft">{openPlan.isBackup ? 'Or paste a backup that you copied as text.' : openPlan.hint}</p>
        <div class="field-row">
          <TextInput
            text={openPlan.text}
            label={openPlan.isBackup ? 'Backup as text' : 'Plan link'}
            placeholder={openPlan.isBackup ? 'Text' : 'Link or text'}
            autocomplete="off"
            onType={openPlan.type}
            onEnter={openPlan.open}
            inputRef={focus.inputRef}
          />
          <button type="button" class="primary" onClick={openPlan.open} disabled={!openPlan.text.trim()}>
            Open
          </button>
        </div>
        <Problem text={openPlan.error} />
        {!openPlan.isBackup && file}
      </div>
    </Dialog>
  );
}
