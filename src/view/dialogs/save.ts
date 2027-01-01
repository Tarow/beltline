import { itemIcon } from '../../core/catalog';
import { countOf, toRate } from '../../core/format';
import { SETTINGS_TAKEN } from '../../planner/SaveImport';
import type { SaveChoice } from '../../planner/state';
import { amountText, type ViewContext } from '../context';

/** The window for taking over what a save says. */
export function buildSave({ planner, state: { importing } }: ViewContext) {
  const choice = importing?.is === 'read' ? importing : null;
  const { worlds } = planner;
  return {
    /** Which world it goes into, if there are several. */
    into: worlds.hasSeveral ? `Goes into ${worlds.open.name}.` : '',
    isReading: importing?.is === 'reading',
    error: importing?.is === 'failed' ? importing.error : '',
    open: (file: File) => void planner.saveImport.open(file),
    pick: choice && !choice.plans ? buildPick(planner, choice) : null,
    review: choice?.plans ? buildReview(planner, choice.plans) : null,
  };
}

function buildPick({ saveImport }: ViewContext['planner'], { found, picked, undoSettings }: SaveChoice) {
  const isAll = found.every((f) => f.twin || picked.includes(f.id));
  return {
    settings: undoSettings && { text: SETTINGS_TAKEN, undo: () => saveImport.undoSettings() },
    all: found.some((f) => !f.twin)
      ? { text: isAll ? 'Select none' : 'Select all', run: () => saveImport.pickAll(!isAll) }
      : null,
    rows: found.map(({ id, name, products, parts, twin }) => ({
      id,
      name,
      icons: products.slice(0, 2).map(itemIcon),
      size: countOf(
        parts.reduce((sum, part) => sum + part.length, 0),
        'machine',
      ),
      twin: twin && `Looks like ${twin}`,
      isOn: picked.includes(id),
      toggle: () => saveImport.toggle(id),
      split: parts.length > 1 ? () => saveImport.split(id) : null,
    })),
    merge: picked.length > 1 ? () => saveImport.merge() : null,
    next: picked.length ? () => saveImport.review() : null,
  };
}

function buildReview({ saveImport }: ViewContext['planner'], plans: NonNullable<SaveChoice['plans']>) {
  return {
    rows: plans.map(({ plan: { id, name, goals }, differences }) => ({
      id,
      name,
      icons: goals.slice(0, 2).map((g) => itemIcon(g.id)),
      products: goals.map((g) => amountText(g.id, toRate(g.text))).join(', '),
      rename: (text: string) => saveImport.rename(id, text),
      differences,
      summary: differences.length ? `${countOf(differences.length, 'difference')} from the game` : 'Matches the game',
    })),
    addText: `Add ${countOf(plans.length, 'factory')}`,
    add: () => saveImport.add(),
    back: () => saveImport.backToPicking(),
  };
}
