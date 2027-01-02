import { itemIcon, itemName, POWER } from '../../core/catalog';
import { countOf, formatAmount, toRate } from '../../core/format';
import { NODES } from '../../data/world';
import { distance, formatDistance, regionName } from '../../map/terrain';
import { automaticName, suppliersIn } from '../../plan/content';
import { SETTINGS_TAKEN } from '../../planner/SaveImport';
import type { SaveChoice } from '../../planner/state';
import { middleOf, partsOf, type FoundFactory } from '../../save/found';
import { ratesOf } from '../../save/rates';
import type { ItemId } from '../../types';
import { amountText, rateText, type ViewContext } from '../context';
import { buildFoundMap, foundSize } from './foundMap';

/** The window for taking over what a save says. */
export function buildSave(ctx: ViewContext) {
  const { planner } = ctx;
  const { importing } = ctx.state;
  const { worlds } = planner;
  return {
    /** Which world it goes into, if there are several. */
    into: worlds.hasSeveral ? `Goes into ${worlds.open.name}.` : '',
    isReading: importing?.is === 'reading',
    error: importing?.is === 'failed' ? importing.error : '',
    open: (file: File) => void planner.saveImport.open(file),
    pick:
      importing?.is === 'read'
        ? buildPick(ctx, { ...importing, shown: importing.shown || (ctx.narrow ? '' : importing.found[0].id) })
        : null,
  };
}

const countBy = <T>(list: T[], keyOf: (value: T) => string) => {
  const counts = new Map<string, number>();
  list.forEach((value) => counts.set(keyOf(value), (counts.get(keyOf(value)) ?? 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1]);
};

function buildPick(ctx: ViewContext, choice: SaveChoice) {
  const { saveImport } = ctx.planner;
  const { game, found, plans, picked, shown, names, undoSettings } = choice;
  const isAll = found.every((f) => f.twin || picked.includes(f.id));
  const nameOf = (f: FoundFactory) => names[f.id]?.trim() || f.name;
  const size = foundSize(ctx);
  const rows = found.map((f, i) => {
    const buildings = f.parts.flat().map((b) => game.buildings[b]);
    return {
      id: f.id,
      name: nameOf(f),
      icons: f.products.slice(0, 2).map(itemIcon),
      makes: plans[i].plan.goals.map((g) => amountText(g.id, toRate(g.text))).join(', '),
      about: `${regionName(middleOf(buildings))}, ${countOf(buildings.length, 'machine')}`,
      twin: f.twin && `Looks like ${f.twin}`,
      isOn: picked.includes(f.id),
      isShown: f.id === shown,
      toggle: () => saveImport.toggle(f.id),
      show: () => (ctx.narrow && f.id === shown ? saveImport.hide() : saveImport.show(f.id)),
    };
  });
  return {
    width: size.dialog,
    listWidth: size.list,
    isNarrow: ctx.narrow,
    settings: undoSettings && { text: SETTINGS_TAKEN, undo: () => saveImport.undoSettings() },
    all: found.some((f) => !f.twin)
      ? { text: isAll ? 'Select none' : 'Select all', run: () => saveImport.pickAll(!isAll) }
      : null,
    rows,
    map: buildFoundMap(ctx, choice, nameOf),
    shown: shown ? buildShown(ctx, choice, nameOf) : null,
    addText: picked.length ? `Add ${countOf(picked.length, 'factory')}` : 'Add factories',
    add: picked.length ? () => saveImport.add() : null,
  };
}

/** Everything about the one that is looked at. */
function buildShown({ planner }: ViewContext, choice: SaveChoice, nameOf: (f: FoundFactory) => string) {
  const { saveImport } = planner;
  const { game, found, plans, shown, names } = choice;
  const index = found.findIndex((f) => f.id === shown);
  const factory = found[index];
  const { plan, differences } = plans[index];
  const buildingsOf = (f: FoundFactory) => f.parts.flat().map((i) => game.buildings[i]);
  const buildings = buildingsOf(factory);
  const at = middleOf(buildings);
  const { make, use } = ratesOf(buildings);
  const parts = planner.cache.latest('found parts', factory.id, () => partsOf(game, factory));
  const row = (id: ItemId, rate: number, from = '') => ({
    id,
    icon: itemIcon(id),
    name: id === POWER ? 'Power' : itemName(id),
    amount: id === POWER ? rateText(id, rate) : formatAmount(rate),
    from,
  });
  const givers = (item: ItemId) =>
    suppliersIn(plan)
      .filter((s) => s.item === item)
      .map((s) => nameOf(found[plans.findIndex((p) => p.plan.id === s.from)]))
      .join(', ');
  return {
    id: factory.id,
    name: names[factory.id] ?? factory.name,
    /** What it is called without a name. */
    plainName: automaticName(plan.goals),
    rename: (text: string) => saveImport.rename(factory.id, text),
    outs: plan.goals.map((g) => row(g.id, toRate(g.text))),
    ins: Object.keys(plan.bring).map((id) => row(id, (use[id] ?? 0) - (make[id] ?? 0), givers(id))),
    machines: countBy(buildings, (b) => b.machine)
      .map(([machine, n]) => countOf(n, machine))
      .join(', '),
    nodes: countBy(plan.nodes, (i) => itemName(NODES[i].item))
      .map(([ore, n]) => `${n} ${ore}`)
      .join(', '),
    differences,
    /** The others, the nearest first. */
    others: found
      .filter((f) => f !== factory)
      .map((f) => ({ id: f.id, name: nameOf(f), away: distance(at, middleOf(buildingsOf(f))) }))
      .sort((a, b) => a.away - b.away)
      .map(({ id, name, away }) => ({ id, text: `${name}, ${formatDistance(away)}` })),
    merge: (other: string) => saveImport.merge(factory.id, other),
    split: parts && (() => saveImport.split(factory.id, parts)),
  };
}
