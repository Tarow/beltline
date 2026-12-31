import { ALTERNATES } from '../core/catalog';
import { BackupFile } from '../planner/BackupFile';
import { ownAddress } from '../planner/address';
import type { ViewContext } from './context';
import { describeSave } from './game';

/** The one of the plan on screen. On a page of its own, the one that new plans start with. */
export const minerShown = ({ page, gear, miner }: ViewContext['state']) => (page ? gear.miner : miner);

/** What every plan goes by. Plans link to these too. */
export function buildCommonSettings({ planner, state }: ViewContext) {
  const { gear, owned } = state;
  const unlocked = ALTERNATES.filter((r) => owned[r.name]).length;
  const gearNames = [
    `Miner Mk.${minerShown(state)}`,
    gear.belt && `belt Mk.${gear.belt}`,
    gear.pipe && `pipe Mk.${gear.pipe}`,
  ].filter(Boolean);
  return {
    recipes: {
      name: 'Alternate recipes',
      value: unlocked ? `${unlocked} of ${ALTERNATES.length} unlocked` : 'Add yours',
      open: () => planner.openDialog('book'),
    },
    gear: {
      name: 'What you can build',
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
    gameAbout: group
      ? `These count for every plan and everyone in ${group.name}. The miner is for new plans.`
      : 'These count for every plan. The miner is for new ones.',
    backupAbout: group
      ? `One file with the plans of ${group.name}, the save and the recipes. Your own plans aren't in it.`
      : 'One file with your plans, your save and your recipes.',
    game: [
      { name: 'Your save', value: describeSave(ctx)?.text ?? 'Not uploaded', open: () => planner.saveImport.ask() },
      ...(ctx.state.game ? [{ name: 'Parts in your save', value: '', open: () => planner.openDialog('parts') }] : []),
      recipes,
      gear,
    ],
    reserve: {
      isOn: !ctx.state.gear.overlap,
      about: ctx.state.gear.overlap
        ? 'Plans can use the same nodes, for example to compare versions. Nodes mined in your save still count.'
        : 'A plan with a place on the map keeps its nodes, and other plans get what is left.',
      toggle: () => planner.setState({ gear: { ...ctx.state.gear, overlap: ctx.state.gear.overlap ? 0 : 1 } }),
    },
    themes: [
      { name: 'Light', isOn: !dark, pick: () => planner.setState({ dark: false }) },
      { name: 'Dark', isOn: dark, pick: () => planner.setState({ dark: true }) },
    ],
    backup: BackupFile.isPossible ? describeBackup(backup, !!group, () => void planner.startBackup()) : null,
    // Downloads don't work inside another page, so there everything is copied as text.
    save: ownAddress()
      ? { label: 'Save a backup', run: () => library.saveFile() }
      : { label: 'Copy everything as text', run: () => void library.share(true) },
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
      start: { label: 'Back up automatically', run: turnOn },
    };
  const stop = () => backup.stop();
  if (state.is === 'on')
    return {
      text: `Backed up to ${state.name} with every change${isShared ? ', without the shared plans' : ''}.`,
      isFailing: false,
      stop,
    };
  const { text, label, run } = backup.trouble!;
  return { text, isFailing: true, start: { label, run }, stop };
};
