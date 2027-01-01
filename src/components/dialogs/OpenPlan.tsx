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
      <FileButton
        label={openPlan.isBackup ? 'Choose file' : 'Choose backup file'}
        accept=".json,application/json"
        onPick={openPlan.openFile}
      />
    </div>
  );
  return (
    <Dialog title={openPlan.title} width={520} scrolls>
      <div class="dialog-page">
        {openPlan.isBackup && file}
        {openPlan.isBackup && <p class="soft">Or paste it as text</p>}
        <div class="field-row">
          <TextInput
            text={openPlan.text}
            label={openPlan.isBackup ? 'Backup as text' : openPlan.hint}
            placeholder={openPlan.isBackup ? 'Text' : openPlan.hint}
            autocomplete="off"
            onType={openPlan.type}
            onEnter={openPlan.open}
            inputRef={focus.inputRef}
          />
          <button
            type="button"
            class="primary"
            onClick={openPlan.open}
            disabled={openPlan.isBusy || !openPlan.text.trim()}
          >
            Open
          </button>
        </div>
        <Problem text={openPlan.error} />
        {openPlan.hasFile && !openPlan.isBackup && file}
      </div>
    </Dialog>
  );
}
