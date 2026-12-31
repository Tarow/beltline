import { itemIcon, itemName } from '../core/catalog';
import { byName, formatAmount, joinNames, toRate } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import { suppliersIn } from '../plan/content';
import { nodeUseOf } from '../plan/nodeUse';
import type { Factory } from '../planner/PlanNetwork';
import { describeConnection } from './connection';
import { amountText, type ViewContext } from './context';
import { buildPicker } from './dialogs/picker';
import { nodeLacks } from './mining';
import { progressText } from './progress';

/** With fewer plans, all of them are in sight anyway. */
const SEARCH_FROM = 8;
const QUICK_SHOWN = 5;

/** What is rarely done with a plan. Most of it is seen in the list. */
export function listPlanActions(planner: ViewContext['planner'], { id, name, at }: Factory) {
  const { library, map, state, isOnMap } = planner;
  const there = (run: () => void) => () => {
    if (state.page !== 'plans') planner.openPage('plans');
    run();
  };
  return [
    { name: 'Rename', run: there(() => library.startRenaming(id, name)) },
    { name: 'Copy as quick plan', run: there(() => library.copy(id, name)) },
    ...(at && isOnMap && !state.finding ? [{ name: 'Find another place', run: () => map.findPlace() }] : []),
    ...(at ? [{ name: 'Take off the map', run: () => library.takeOffMap(id, name) }] : []),
    { name: 'Delete', run: there(() => library.remove(id, name)) },
  ];
}

const nameInList = ({ name, plan: { goals } }: Factory) =>
  `${name} ${goals.map((g) => itemName(g.id)).join(' ')}`.toLowerCase();

/** The page with all plans. */
export function buildPlans(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { library, network } = planner;
  const { plans, renaming, planQuery } = state;
  // Someone else can have brought them back, and changed them since.
  const isBack = (id: string) => plans.some((p) => p.id === id);
  const deleted = state.deleted?.plans.every(({ plan }) => isBack(plan.id)) ? null : state.deleted;

  const query = planQuery.trim().toLowerCase();
  const all = plans.map((p) => network.find(p.id)!);
  const found = all.filter((f) => nameInList(f).includes(query));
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
      /** The new name while it is being typed. */
      draft: renaming?.id === id ? renaming.text : null,
      open: () => void planner.openPlan(id),
      more: listPlanActions(planner, factory),
    };
  };
  const factoryRow = (factory: Factory) => {
    const warning = missingAt(planner, factory) || shortageAt(planner, factory);
    return { ...describe(factory), status: warning || progressText(planner, factory.id), isShort: !!warning };
  };
  const quickRow = (factory: Factory) => {
    const row = describe(factory);
    const isNamed = plans.some((p) => p.id === factory.id && p.name);
    const customers = all.filter((f) => f.at && suppliersIn(f.plan).some((s) => s.from === factory.id));
    return {
      ...row,
      title: isNamed ? row.name : row.products,
      products: isNamed ? row.products : '',
      purpose: customers.length ? `for ${joinNames(customers.map((f) => f.name))}` : '',
      addToMap: () => void planner.map.openFactory(factory.id),
    };
  };

  const connection = describeConnection(planner);
  const describeSaving = () => {
    if (state.saveFailing) return "This browser isn't letting plans be saved. They last until you close this page.";
    if (connection?.isBad) return connection.text;
    if (!plans.length) return 'Pick a product to see every step, from ore to the finished part.';
    if (connection) return 'Everyone in this group can change these. They are saved as you go.';
    return 'Saved in this browser as you go.';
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
    emptyText: plans.length && !found.length ? `No plan has "${planQuery.trim()}" in its name or products.` : '',
    factories: factories.map(factoryRow),
    quick: shown.map(quickRow),
    showAll: shown.length < quick.length ? () => planner.setState({ allQuick: true }) : null,
    /** One alone has the same in its own menu. */
    quickActions: spare > 1 ? [{ name: 'Delete all', run: () => library.removeQuick() }] : null,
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

type Lack = { item: string; amount: number };
const firstOf = ([{ item, amount }, ...more]: Lack[], unit: string) =>
  `${formatAmount(amount)}${unit} ${itemName(item)}${more.length ? ` and ${more.length} more` : ''}`;

/** What a factory doesn't get enough of, from others or from its nodes. Or an empty text. */
function missingAt({ network }: ViewContext['planner'], factory: Factory) {
  const { id, plan } = factory;
  const imports = Object.keys(plan.bring)
    .map((item): Lack => ({ item, amount: network.supply(item, id)?.short ?? 0 }))
    .filter((l) => l.amount);
  const ores = nodeLacks(nodeUseOf(plan, network.solve(factory))).map((l): Lack => ({ item: l.id, amount: l.rate }));
  const lacks = [...imports, ...ores];
  return lacks.length ? `Lacks ${firstOf(lacks, '')}` : '';
}
/** What a factory makes too little of for the others, or an empty text. */
function shortageAt({ network }: ViewContext['planner'], { id }: Factory) {
  const flows = network.flows();
  const lacks = flows
    .requested(id)
    .map((item): Lack => ({ item, amount: flows.shortage(id, item) }))
    .filter((l) => l.amount > NOTICEABLE);
  return lacks.length ? `Other factories need ${firstOf(lacks, ' more')}` : '';
}
