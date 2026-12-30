import { itemIcon, itemName } from '../core/catalog';
import { formatAmount, toRate } from '../core/format';
import { automaticName, type SavedPlan } from '../plan/content';
import { NOTICEABLE } from '../game/flows';
import type { ViewContext } from './context';

/** What is rarely done with a plan. The result is seen in the list. */
export function listPlanActions({ library, state }: ViewContext['planner'], id: string, name: string) {
  const there = (run: () => void) => () => {
    if (state.page !== 'plans') library.open();
    run();
  };
  return [
    { name: 'Rename', run: there(() => library.startRenaming(id, name)) },
    { name: 'Copy', run: there(() => library.copy(id, name)) },
    ...(state.plans.length > 1 ? [{ name: 'Delete', run: there(() => library.remove(id, name)) }] : []),
  ];
}

/** The page with all plans. */
export function buildPlans({ planner, state }: ViewContext) {
  const { library, sharing } = planner;
  const { plans, renaming, deleted } = state;

  const row = ({ id, name: ownName, goals }: SavedPlan) => {
    const name = ownName || automaticName(goals);
    return {
      id,
      name,
      icons: goals.slice(0, 2).map((g) => itemIcon(g.id)),
      products: goals.map((g) => `${formatAmount(toRate(g.text))} ${itemName(g.id)}`).join(', '),
      warning: shortageAt(planner, id),
      /** The new name while it is being typed. */
      draft: renaming?.id === id ? renaming.text : null,
      open: () => void planner.openPlan(id),
      more: listPlanActions(planner, id, name),
    };
  };
  return {
    saveNote: state.saveFailing
      ? "This browser isn't letting plans be saved. They last until you close this page."
      : sharing?.open
        ? 'Everyone in this group can change these. They are saved as you go.'
        : 'Saved in this browser as you go.',
    isFailing: state.saveFailing,
    rows: plans.map(row),
    emptyText: plans.length ? '' : 'Nothing here yet. Start with what you want to make.',
    typeName: (text: string) => renaming && planner.setState({ renaming: { ...renaming, text } }),
    finishRenaming: () => library.finishRenaming(),
    cancelRenaming: () => library.stopRenaming(),
    note: state.note,
    deleted: deleted && { label: deleted.label, undo: () => library.restore() },
    startNew: () => {
      planner.openDialog('picker');
      planner.setState({ picking: 'new' });
    },
    openOther: () => planner.openDialog('open', 'input'),
  };
}

/** What a plan makes too little of for the others, or an empty text. */
function shortageAt({ network }: ViewContext['planner'], id: string) {
  const factory = network.find(id);
  if (!factory) return '';
  const lacks = network
    .requested(id)
    .map((item) => ({ item, amount: network.shortage(factory, item) }))
    .filter((l) => l.amount > NOTICEABLE);
  if (!lacks.length) return '';
  const more = lacks.length > 1 ? ` and ${lacks.length - 1} more` : '';
  return `Makes ${formatAmount(lacks[0].amount)} too few ${itemName(lacks[0].item)}${more}`;
}
