import { ALTERNATES } from '../core/catalog';
import { BackupFile } from '../planner/BackupFile';
import { ownAddress } from '../planner/address';
import type { ViewContext } from './context';

/** What every plan goes by. Plans link to these too. */
export function buildCommonSettings({ planner, state }: ViewContext) {
  const { gear, owned, miner } = state;
  const unlocked = ALTERNATES.filter((r) => owned[r.name]).length;
  const gearNames = [
    `Miner Mk.${miner}`,
    gear.belt && `belt Mk.${gear.belt}`,
    gear.pipe && `pipe Mk.${gear.pipe}`,
  ].filter(Boolean);
  return {
    recipes: {
      name: 'Alternate recipes',
      value: `${unlocked} of ${ALTERNATES.length}`,
      open: () => planner.openDialog('book'),
    },
    gear: {
      name: 'Unlocked tiers',
      value: gearNames.join(', '),
      open: () => planner.openDialog('gear'),
    },
  };
}

/** The page with everything that isn't about one plan. */
export function buildSettings(ctx: ViewContext) {
  const { planner, dark } = ctx;
  const { library, backup, sharing } = planner;
  const { recipes, gear } = buildCommonSettings(ctx);
  const group = sharing?.open;
  return {
    gameAbout: group ? `Shared with everyone in ${group.name}.` : '',
    backupAbout: group ? `Only the plans of ${group.name}, not your own.` : '',
    game: [recipes, gear, { name: 'Import from a save', value: '', open: () => planner.saveImport.ask() }],
    themes: [
      { name: 'Light', isOn: !dark, pick: () => planner.setState({ dark: false }) },
      { name: 'Dark', isOn: dark, pick: () => planner.setState({ dark: true }) },
    ],
    backup: BackupFile.isPossible ? describeBackup(backup, !!group, () => void planner.startBackup()) : null,
    // Downloads don't work inside another page, so there everything is copied as text.
    save: ownAddress()
      ? { label: 'Save', about: 'Save a backup', run: () => library.saveFile() }
      : { label: 'Copy everything as text', about: undefined, run: () => void library.share(true) },
    restore: () => planner.openDialog('open', 'input'),
  };
}

interface BackupRow {
  text: string;
  isFailing: boolean;
  start?: { label: string; run: () => void };
  stop?: () => void;
}
/** The file on disk that follows every change, where the browser can do that. */
const describeBackup = (backup: BackupFile, isShared: boolean, turnOn: () => void): BackupRow => {
  const { state } = backup;
  if (state.is === 'off')
    return {
      text: '',
      isFailing: false,
      start: { label: 'Auto backup', run: turnOn },
    };
  const stop = () => backup.stop();
  if (state.is === 'on')
    return {
      text: `Backing up to ${state.name}${isShared ? ', without the shared plans' : ''}`,
      isFailing: false,
      stop,
    };
  const { text, label, run } = backup.trouble!;
  return { text, isFailing: true, start: { label, run }, stop };
};
