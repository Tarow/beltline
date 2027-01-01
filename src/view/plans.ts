import { itemIcon, itemName } from '../core/catalog';
import { byName, formatAmount, joinNames, toRate } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import type { Factory } from '../planner/PlanNetwork';
import type { Target } from '../types';
import { lacksOf } from './balance';
import { describeConnection } from './connection';
import { amountText, type ViewContext } from './context';
import { buildPicker } from './dialogs/picker';
import { progressText } from './progress';
import { SEARCH_FROM, searchFactories } from './search';

const QUICK_SHOWN = 5;

/** The name of a plan while it is being typed, in its row or at the top of the open plan. */
export function buildRenaming(planner: ViewContext['planner'], id: string) {
  const { library, state } = planner;
  const { renaming } = state;
  if (renaming?.id !== id) return null;
  return {
    text: renaming.text,
    type: (text: string) => planner.setState({ renaming: { id, text } }),
    finish: () => library.finishRenaming(),
    cancel: () => library.stopRenaming(),
  };
}

/** What is rarely done with a plan. Most of it is seen in the list. */
export function listPlanActions(planner: ViewContext['planner'], { id, name, at }: Factory) {
  const { library, state } = planner;
  const copy = () => {
    if (state.page !== 'plans') planner.openPage('plans');
    library.copy(id, name);
  };
  const remove = () => {
    if (planner.isPlanOpen) planner.leavePlan();
    library.remove(id, name);
  };
  return [
    { name: 'Rename', run: () => library.startRenaming(id, name) },
    { name: 'Copy as quick plan', run: copy },
    ...(at ? [{ name: 'Take off the map', run: () => library.takeOffMap(id, name) }] : []),
    { name: 'Delete', run: remove },
  ];
}

/** The page with all plans. */
export function buildPlans(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { library, network } = planner;
  const { plans, renaming, planQuery } = state;
  // Someone else can have brought them back, and changed them since.
  const isBack = (id: string) => plans.some((p) => p.id === id);
  const deleted = state.deleted?.plans.every(({ plan }) => isBack(plan.id)) ? null : state.deleted;

  const query = planQuery.trim();
  const all = plans.map((p) => network.find(p.id)!);
  const found = query ? searchFactories(network, all, query).map((f) => f.factory) : all;
  const factories = found.filter((f) => f.at).sort((a, b) => byName(a.name, b.name));
  const quick = found.filter((f) => !f.at).reverse();
  const isShown = ({ id }: Factory, i: number) => !!query || state.allQuick || i < QUICK_SHOWN || id === renaming?.id;

  const describe = (factory: Factory) => {
    const { id, name, plan } = factory;
    return {
      id,
      name,
      icons: plan.goals.slice(0, 2).map((g) => itemIcon(g.id)),
      products: plan.goals.map((g) => amountText(g.id, toRate(g.text))).join(', '),
      renaming: buildRenaming(planner, id),
      open: () => void planner.openPlan(id),
      more: listPlanActions(planner, factory),
    };
  };
  const factoryRow = (factory: Factory) => {
    const warning = describeLacks(lacksOf(network, factory)) || shortageAt(planner, factory);
    return {
      ...describe(factory),
      status: warning || progressText(planner, factory.id),
      isShort: !!warning,
      isDraft: factory.isDraft,
    };
  };
  const quickRow = (factory: Factory) => {
    const row = describe(factory);
    const isNamed = plans.some((p) => p.id === factory.id && p.name);
    const customers = all.filter((f) => f.at && f.sources.has(factory.id));
    return {
      ...row,
      title: isNamed ? row.name : row.products,
      products: isNamed ? row.products : '',
      purpose: customers.length ? `for ${joinNames(customers.map((f) => f.name))}` : '',
      tryOnMap: () => void planner.map.openFactory(factory.id),
    };
  };

  const connection = describeConnection(planner);
  const describeSaving = () => {
    if (state.saveFailing) return "This browser can't save. Your plans are lost when you close this page.";
    if (connection?.isBad) return connection.text;
    return plans.length && !connection ? 'Saved in this browser' : '';
  };
  const spare = query ? 0 : library.quickPlans().spare.length;
  const shown = quick.filter(isShown);
  return {
    text: describeSaving(),
    isFailing: state.saveFailing || !!connection?.isBad,
    search:
      plans.length >= SEARCH_FROM || query
        ? { text: planQuery, type: (text: string) => planner.setState({ planQuery: text }) }
        : null,
    emptyText: plans.length && !found.length ? `Nothing matches "${query}"` : '',
    factories: factories.map(factoryRow),
    quick: shown.map(quickRow),
    showAll: shown.length < quick.length ? () => planner.setState({ allQuick: true }) : null,
    /** One alone has the same in its own menu. */
    quickActions: spare > 1 ? [{ name: 'Delete all', run: () => library.removeQuick() }] : null,
    /** For the first plan, which is picked right on the page. */
    first: plans.length ? null : buildPicker(ctx, 'new'),
    note: state.note,
    deleted: deleted && { label: deleted.label, undo: () => library.restore() },
    startNew: () => {
      planner.openDialog('picker');
      planner.setState({ picking: 'new' });
    },
    openOther: () => planner.openDialog('open', 'input'),
  };
}

const describeLacks = ([first, ...more]: Target[], whose = '') =>
  first
    ? `${itemName(first.id)}: ${formatAmount(first.rate)} short${whose}${more.length ? `, and ${more.length} more` : ''}`
    : '';

/** What a factory makes too little of for the others, or an empty text. */
function shortageAt({ network }: ViewContext['planner'], { id }: Factory) {
  const flows = network.flows();
  const lacks = flows
    .requested(id)
    .map((item): Target => ({ id: item, rate: flows.shortage(id, item) }))
    .filter((l) => l.rate > NOTICEABLE);
  return describeLacks(lacks, ' for others');
}
