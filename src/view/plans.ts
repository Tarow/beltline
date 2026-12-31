import { itemIcon, itemName } from '../core/catalog';
import { formatAmount, toRate } from '../core/format';
import { automaticName, type SavedPlan } from '../plan/content';
import { NOTICEABLE } from '../game/flows';
import { describeConnection } from './connection';
import type { ViewContext } from './context';
import { buildPicker } from './dialogs/picker';

/** What is rarely done with a plan. The result is seen in the list. */
export function listPlanActions(planner: ViewContext['planner'], id: string, name: string) {
  const { library, state } = planner;
  const there = (run: () => void) => () => {
    if (state.page !== 'plans') planner.openPage('plans');
    run();
  };
  return [
    { name: 'Rename', run: there(() => library.startRenaming(id, name)) },
    { name: 'Copy', run: there(() => library.copy(id, name)) },
    { name: 'Delete', run: there(() => library.remove(id, name)) },
  ];
}

/** The page with all plans. */
export function buildPlans(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { library } = planner;
  const { plans, renaming } = state;
  // Someone else can have brought it back, and changed it since.
  const deleted = plans.some((p) => p.id === state.deleted?.plan.id) ? null : state.deleted;

  const row = ({ id, name: ownName, goals, bring }: SavedPlan) => {
    const name = ownName || automaticName(goals);
    return {
      id,
      name,
      icons: goals.slice(0, 2).map((g) => itemIcon(g.id)),
      products: goals.map((g) => `${formatAmount(toRate(g.text))} ${itemName(g.id)}`).join(', '),
      warning: missingAt(planner, id, bring) || shortageAt(planner, id),
      /** The new name while it is being typed. */
      draft: renaming?.id === id ? renaming.text : null,
      open: () => void planner.openPlan(id),
      more: listPlanActions(planner, id, name),
    };
  };
  const connection = describeConnection(planner);
  const describe = () => {
    if (state.saveFailing) return "This browser isn't letting plans be saved. They last until you close this page.";
    if (connection?.isBad) return connection.text;
    if (!plans.length) return 'Pick a product to see every step, from ore to the finished part.';
    if (connection) return 'Everyone in this group can change these. They are saved as you go.';
    return 'Saved in this browser as you go.';
  };
  return {
    text: describe(),
    isFailing: state.saveFailing || !!connection?.isBad,
    rows: plans.map(row),
    /** For the first plan, which is picked right on the page. */
    first: plans.length ? null : buildPicker(ctx, 'new'),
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

/** What a plan doesn't get enough of from others, or an empty text. */
function missingAt({ network }: ViewContext['planner'], id: string, bring: SavedPlan['bring']) {
  const lacks = Object.keys(bring)
    .map((item) => ({ item, amount: network.supply(item, id)?.short ?? 0 }))
    .filter((l) => l.amount);
  return lacks.length ? `Lacks ${firstOf(lacks, '')}` : '';
}
/** What a plan makes too little of for the others, or an empty text. */
function shortageAt({ network }: ViewContext['planner'], id: string) {
  const flows = network.flows();
  const lacks = flows
    .requested(id)
    .map((item) => ({ item, amount: flows.shortage(id, item) }))
    .filter((l) => l.amount > NOTICEABLE);
  return lacks.length ? `Other plans need ${firstOf(lacks, ' more')}` : '';
}
const firstOf = ([{ item, amount }, ...more]: { item: string; amount: number }[], unit: string) =>
  `${formatAmount(amount)}${unit} ${itemName(item)}${more.length ? ` and ${more.length} more` : ''}`;
